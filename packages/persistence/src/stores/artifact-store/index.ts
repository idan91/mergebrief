// The `ArtifactStore`: the ONLY write path for the five span artifact
// tables and the brief's `chunk_layout` sidecar, bound to one scope `ctx`
// like `createTenantRepository`. It unwraps `AppDatabase` with the
// in-package `internal()`, never re-exported. Every span table reads and
// writes through one `SpanArtifactAccess`, which owns the scope filter, the
// scope stamp and the in-transaction parent check; a store here names only
// its table, its columns and its own body rules.
import { and, asc, desc, eq, inArray, sql } from "drizzle-orm";
import { captureBriefRequest } from "../explanation-history/observations";
import { traceStore } from "../trace-store";
import {
  isDeltaSkipRecord,
  isDeltaUnchangedRecord,
  isRevisionNarrativeSkipRecord,
  isRevisionNarrativeUnchangedRecord,
  readBriefSessionFacts,
} from "brief-core/artifact";
import { type AppDatabase, internal, type Tx } from "../../db/handle";
import { brief } from "../../schema/brief";
import { comparisonMarks } from "../../schema/comparison-marks";
import { delta } from "../../schema/delta";
import { hunkSpan } from "../../schema/hunk-span";
import { revisionNarrative } from "../../schema/revision-narrative";
import { isOpenToReaders } from "../open-brief";
import { resolveScope, ScopeViolationError } from "../scope";
import type { ScopeContext } from "../scope-context";
import type { BriefRowId, PullRequestRowId } from "../../types";
import {
  createChunkLayoutStore,
  replaceChunkLayout,
  shapeChunkLayoutColumns,
} from "./chunk-layout";
import { InvalidArtifactBodyError } from "./errors";
import { ComparisonMarksBodySchema, HunkSpansSchema } from "./schemas";
import { createSpanArtifactAccess } from "./span-artifact";
import type {
  ArtifactStore,
  BriefStore,
  BriefWriteInput,
  ComparisonMarksStore,
  DeltaStore,
  HunkSpanStore,
  Origin,
  RevisionNarrativeStore,
} from "./types";

export { InvalidArtifactBodyError } from "./errors";

/** The `brief` columns a review session's record limits read. */
interface SessionRecordCounts {
  readonly sessionChunkCount: number | null;
  readonly sessionGroupCount: number | null;
  readonly sessionFlagCount: number | null;
}

function deriveSessionRecordCounts(body: string): SessionRecordCounts {
  const read = readBriefSessionFacts(body);
  if (!read.ok) {
    return {
      sessionChunkCount: null,
      sessionGroupCount: null,
      sessionFlagCount: null,
    };
  }
  return {
    sessionChunkCount: read.value.markableChunkCount,
    sessionGroupCount: read.value.groupIds.length,
    sessionFlagCount: read.value.flags.length,
  };
}

const briefSpanColumns = {
  id: brief.id,
  baseSha: brief.baseSha,
  headSha: brief.headSha,
  headIndex: brief.headIndex,
  createdAt: brief.createdAt,
};

interface BodyInput extends Origin {
  readonly body: string;
  readonly bodyVersion: number;
}

/** The origin trio, the body, and the version stamp. */
function shapeBodyColumns(input: BodyInput) {
  return {
    provider: input.provider,
    model: input.model,
    effort: input.effort,
    body: input.body,
    bodyVersion: input.bodyVersion,
  };
}

const MS_PER_SECOND = 1_000;

/** The database's clock, which every reader compares with. */
function deriveOpensAt(opensInMs: number | undefined) {
  if (opensInMs === undefined) {
    return null;
  }
  const seconds = opensInMs / MS_PER_SECOND;
  return sql`now() + make_interval(secs => ${seconds})`;
}

/** Every `brief` column past the natural key; a rewrite replaces all of them. */
function shapeBriefColumns(input: BriefWriteInput) {
  return {
    headIndex: input.headIndex,
    commitCount: input.commitCount,
    ...shapeBodyColumns(input),
    repoConfig: input.repoConfig ?? null,
    anchorState: input.anchorState ?? null,
    anchorReason: input.anchorReason ?? null,
    carriedChunkIds:
      input.carriedChunkIds === undefined ? null : [...input.carriedChunkIds],
    usedGroupIds: [...input.usedGroupIds],
    settingsRevision: input.settingsRevision ?? null,
    opensAt: deriveOpensAt(input.opensInMs),
    ...deriveSessionRecordCounts(input.body),
  };
}

/**
 * Build a tenant-scoped `ArtifactStore` over the opaque `AppDatabase`.
 * Constructed alongside `createTenantRepository`; same containment rules: `ctx` is the one
 * place an `installation_id` enters.
 */
export function createArtifactStore(
  handle: AppDatabase,
  ctx: ScopeContext,
): ArtifactStore {
  const db = internal(handle);
  const scope = resolveScope(ctx);
  const briefSpans = createSpanArtifactAccess(db, scope, brief, brief.baseSha);
  const deltaSpans = createSpanArtifactAccess(
    db,
    scope,
    delta,
    delta.baselineSha,
  );
  const narrativeSpans = createSpanArtifactAccess(
    db,
    scope,
    revisionNarrative,
    revisionNarrative.prevHeadSha,
  );
  const marksSpans = createSpanArtifactAccess(
    db,
    scope,
    comparisonMarks,
    comparisonMarks.baselineSha,
  );
  const hopSpans = createSpanArtifactAccess(
    db,
    scope,
    hunkSpan,
    hunkSpan.baselineSha,
  );

  /** The anchoring brief must belong to (ctx, same PR). */
  async function assertBriefAnchored(
    tx: Tx,
    pullRequestId: PullRequestRowId,
    briefId: BriefRowId,
  ): Promise<void> {
    const anchoringBrief = and(
      scope.matchesChild(brief.installationId, brief.pullRequestId),
      eq(brief.id, briefId),
      eq(brief.pullRequestId, pullRequestId),
    );
    const anchors = await tx
      .select({ id: brief.id })
      .from(brief)
      .where(anchoringBrief)
      .limit(1);
    if (anchors[0] === undefined) {
      throw new ScopeViolationError(
        "brief",
        briefId,
        `${scope.label} on pull_request ${pullRequestId}`,
      );
    }
  }

  const briefs: BriefStore = {
    async write(input) {
      const columns = shapeBriefColumns(input);
      const layout =
        input.chunkLayout === undefined
          ? undefined
          : shapeChunkLayoutColumns(input.chunkLayout);
      return briefSpans.write({
        pullRequestId: input.pullRequestId,
        values: {
          pullRequestId: input.pullRequestId,
          baseSha: input.baseSha,
          headSha: input.headSha,
          ...columns,
        },
        set: columns,
        writeDependents: async (tx, row) => {
          await captureBriefRequest(tx, row);
          await replaceChunkLayout(
            tx,
            scope,
            { pullRequestId: input.pullRequestId, briefId: row.id },
            layout,
          );
        },
      });
    },

    async open(pullRequestId, briefId) {
      const written = and(
        scope.matchesChild(brief.installationId, brief.pullRequestId),
        eq(brief.pullRequestId, pullRequestId),
        eq(brief.id, briefId),
      );
      await db.update(brief).set({ opensAt: null }).where(written);
    },

    get(pullRequestId, baseSha, headSha) {
      return briefSpans.get(
        { pullRequestId, lowerSha: baseSha, headSha },
        db.select().from(brief).$dynamic(),
      );
    },

    async has(pullRequestId, baseSha, headSha) {
      const row = await briefSpans.get(
        { pullRequestId, lowerSha: baseSha, headSha },
        db.select({ id: brief.id }).from(brief).$dynamic(),
      );
      return row !== undefined;
    },

    async getRepoConfig(pullRequestId, baseSha, headSha) {
      const row = await briefSpans.get(
        { pullRequestId, lowerSha: baseSha, headSha },
        db.select({ repoConfig: brief.repoConfig }).from(brief).$dynamic(),
      );
      return row === undefined ? undefined : row.repoConfig;
    },

    listForPullRequest(pullRequestId) {
      return briefSpans.list(
        pullRequestId,
        db.select(briefSpanColumns).from(brief).$dynamic(),
        brief.headIndex,
      );
    },

    listOpenForPullRequest(pullRequestId) {
      const open = and(
        scope.matchesChild(brief.installationId, brief.pullRequestId),
        eq(brief.pullRequestId, pullRequestId),
        isOpenToReaders(),
      );
      return db
        .select(briefSpanColumns)
        .from(brief)
        .where(open)
        .orderBy(brief.headIndex);
    },

    async latestForPullRequests(pullRequestIds) {
      if (pullRequestIds.length === 0) {
        return new Map();
      }
      // DISTINCT ON (pull_request_id) + head_index DESC → one newest-brief row
      // per PR in a single query (never the body).
      const scopedBriefs = and(
        scope.matchesChild(brief.installationId, brief.pullRequestId),
        inArray(brief.pullRequestId, [...pullRequestIds]),
        isOpenToReaders(),
      );
      const rows = await db
        .selectDistinctOn([brief.pullRequestId], {
          pullRequestId: brief.pullRequestId,
          ...briefSpanColumns,
        })
        .from(brief)
        .where(scopedBriefs)
        .orderBy(asc(brief.pullRequestId), desc(brief.headIndex));
      return new Map(
        rows.map((row) => [
          row.pullRequestId,
          {
            id: row.id,
            baseSha: row.baseSha,
            headSha: row.headSha,
            headIndex: row.headIndex,
            createdAt: row.createdAt,
          },
        ]),
      );
    },
  };

  const deltas: DeltaStore = {
    delete(pullRequestId, baselineSha, headSha) {
      return deltaSpans.remove({
        pullRequestId,
        lowerSha: baselineSha,
        headSha,
      });
    },
    async write(input) {
      const columns = {
        ...shapeBodyColumns(input),
        skipped: isDeltaSkipRecord(input.body),
        unchanged: isDeltaUnchangedRecord(input.body),
      };
      return deltaSpans.write({
        pullRequestId: input.pullRequestId,
        values: {
          pullRequestId: input.pullRequestId,
          baselineSha: input.baselineSha,
          headSha: input.headSha,
          ...columns,
        },
        set: columns,
      });
    },

    get(pullRequestId, baselineSha, headSha) {
      return deltaSpans.get(
        { pullRequestId, lowerSha: baselineSha, headSha },
        db.select().from(delta).$dynamic(),
      );
    },

    async listForPullRequest(pullRequestId) {
      const rows = await deltaSpans.list(
        pullRequestId,
        db
          .select({
            baselineSha: delta.baselineSha,
            headSha: delta.headSha,
            skipped: delta.skipped,
            unchanged: delta.unchanged,
          })
          .from(delta)
          .$dynamic(),
      );
      return rows;
    },
  };

  const revisionNarratives: RevisionNarrativeStore = {
    async write(input) {
      const columns = {
        briefId: input.briefId,
        ...shapeBodyColumns(input),
        unchanged: isRevisionNarrativeUnchangedRecord(input.body),
        skipped: isRevisionNarrativeSkipRecord(input.body),
      };
      return narrativeSpans.write({
        pullRequestId: input.pullRequestId,
        values: {
          pullRequestId: input.pullRequestId,
          prevHeadSha: input.prevHeadSha,
          headSha: input.headSha,
          ...columns,
        },
        set: columns,
        assertAnchorInScope: (tx) =>
          assertBriefAnchored(tx, input.pullRequestId, input.briefId),
      });
    },

    get(pullRequestId, prevHeadSha, headSha) {
      return narrativeSpans.get(
        { pullRequestId, lowerSha: prevHeadSha, headSha },
        db.select().from(revisionNarrative).$dynamic(),
      );
    },

    listForPullRequest(pullRequestId) {
      return narrativeSpans.list(
        pullRequestId,
        db
          .select({
            prevHeadSha: revisionNarrative.prevHeadSha,
            headSha: revisionNarrative.headSha,
            unchanged: revisionNarrative.unchanged,
            skipped: revisionNarrative.skipped,
          })
          .from(revisionNarrative)
          .$dynamic(),
      );
    },
  };

  // One snapshot pairs the marks with the bodies they certify, including an absent writer.
  // A legacy row's decimal id identifies its only unstamped version. Every
  // subsequent write stamps a 64-character digest, including old writers.
  function selectCertificates() {
    return db
      .select({
        pullRequestId: comparisonMarks.pullRequestId,
        baselineSha: comparisonMarks.baselineSha,
        headSha: comparisonMarks.headSha,
        prevBaseSha: comparisonMarks.prevBaseSha,
        newBaseSha: comparisonMarks.newBaseSha,
        marksDigest: sql<string>`coalesce(nullif(${comparisonMarks.bodyDigest}, ''), ${comparisonMarks.id}::text)`,
        narrativeDigest: sql<
          string | null
        >`coalesce(nullif(${revisionNarrative.bodyDigest}, ''), ${revisionNarrative.id}::text)`,
        narrativeBriefId: revisionNarrative.briefId,
        narrativeUnchanged: revisionNarrative.unchanged,
        deltaDigest: sql<
          string | null
        >`coalesce(nullif(${delta.bodyDigest}, ''), ${delta.id}::text)`,
        deltaSkipped: delta.skipped,
        deltaUnchanged: delta.unchanged,
      })
      .from(comparisonMarks)
      .leftJoin(
        revisionNarrative,
        and(
          scope.matchesChild(
            revisionNarrative.installationId,
            revisionNarrative.pullRequestId,
          ),
          eq(revisionNarrative.pullRequestId, comparisonMarks.pullRequestId),
          eq(revisionNarrative.prevHeadSha, comparisonMarks.baselineSha),
          eq(revisionNarrative.headSha, comparisonMarks.headSha),
        ),
      )
      .leftJoin(
        delta,
        and(
          scope.matchesChild(delta.installationId, delta.pullRequestId),
          eq(delta.pullRequestId, comparisonMarks.pullRequestId),
          eq(delta.baselineSha, comparisonMarks.baselineSha),
          eq(delta.headSha, comparisonMarks.headSha),
        ),
      )
      .$dynamic();
  }

  const comparisonMarksStore: ComparisonMarksStore = {
    listCertificates(pullRequestId) {
      return marksSpans.list(pullRequestId, selectCertificates());
    },
    certificate(pullRequestId, baselineSha, headSha) {
      return marksSpans.get(
        { pullRequestId, lowerSha: baselineSha, headSha },
        selectCertificates(),
      );
    },
    async write(input) {
      const parsed = ComparisonMarksBodySchema.safeParse(input.marks);
      if (!parsed.success) {
        throw new InvalidArtifactBodyError(parsed.error.message);
      }

      // The natural-key SHAs ARE the body's SHA pair.
      const marks = parsed.data;
      const columns = {
        prevBaseSha: input.refs.prevBase,
        newBaseSha: input.refs.newBase,
        body: JSON.stringify(marks),
      };
      return marksSpans.write({
        pullRequestId: input.pullRequestId,
        values: {
          pullRequestId: input.pullRequestId,
          baselineSha: marks.baselineSha,
          headSha: marks.headSha,
          ...columns,
        },
        set: columns,
      });
    },

    get(pullRequestId, baselineSha, headSha) {
      return marksSpans.get(
        { pullRequestId, lowerSha: baselineSha, headSha },
        db.select().from(comparisonMarks).$dynamic(),
      );
    },

    listForPullRequest(pullRequestId) {
      return marksSpans.list(
        pullRequestId,
        db
          .select({
            baselineSha: comparisonMarks.baselineSha,
            headSha: comparisonMarks.headSha,
          })
          .from(comparisonMarks)
          .$dynamic(),
      );
    },

    delete(pullRequestId, baselineSha, headSha) {
      return marksSpans.remove({
        pullRequestId,
        lowerSha: baselineSha,
        headSha,
      });
    },
  };

  const hunkSpans: HunkSpanStore = {
    async write(input) {
      const parsed = HunkSpansSchema.safeParse(input.spans);
      if (!parsed.success) {
        throw new InvalidArtifactBodyError(parsed.error.message);
      }

      const columns = { spans: JSON.stringify(parsed.data) };
      return hopSpans.write({
        pullRequestId: input.pullRequestId,
        values: {
          pullRequestId: input.pullRequestId,
          baselineSha: input.baselineSha,
          headSha: input.headSha,
          ...columns,
        },
        set: columns,
      });
    },

    listForPullRequest(pullRequestId) {
      return hopSpans.list(
        pullRequestId,
        db.select().from(hunkSpan).$dynamic(),
        asc(hunkSpan.id),
      );
    },
  };

  const chunkLayouts = createChunkLayoutStore(db, scope, assertBriefAnchored);

  return {
    ctx,
    briefs: traceStore("briefs", briefs),
    chunkLayouts: traceStore("chunkLayouts", chunkLayouts),
    deltas: traceStore("deltas", deltas),
    revisionNarratives: traceStore("revisionNarratives", revisionNarratives),
    comparisonMarks: traceStore("comparisonMarks", comparisonMarksStore),
    hunkSpans: traceStore("hunkSpans", hunkSpans),
  };
}
