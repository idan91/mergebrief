import { and, asc, eq, gte, lte } from "drizzle-orm";
import { AnchorStates } from "types/generations";
import {
  SavedItemTargetKinds,
  type SavedItemPlacement,
  type SavedItemRevision,
  type SavedItemTarget,
} from "types/reviews";
import { z } from "zod/v4";
import type { Tx } from "../../db/handle";
import { brief } from "../../schema/brief";
import type { BriefRowId, PullRequestRowId } from "../../types";
import type { RowScope } from "../scope";

const MAX_CHAIN_LENGTH = 32;
const sourceSchema = z.object({
  changeGroups: z.array(z.object({ id: z.string() })),
  chunks: z.array(z.object({ id: z.string(), changeGroupId: z.string() })),
  productDiff: z
    .object({
      changes: z.array(
        z.object({ when: z.string(), groupIds: z.array(z.string()) }),
      ),
    })
    .optional(),
});
interface SourceRow extends SavedItemRevision {
  readonly body: string;
  readonly carriedChunkIds: readonly string[] | null;
  readonly anchorState: string | null;
}

export interface QuestionSource {
  readonly carried: ReadonlySet<string>;
  readonly revision: SavedItemRevision;
  readonly placements: ReadonlyMap<string, SavedItemPlacement>;
  readonly chunks: ReadonlyMap<string, string>;
}

function readSource(row: SourceRow): QuestionSource | undefined {
  const source = sourceSchema.safeParse(JSON.parse(row.body));
  if (!source.success) {
    return undefined;
  }
  const { baseSha, headSha, headIndex } = row;
  const revision = { baseSha, headSha, headIndex };
  const { changeGroups, chunks, productDiff } = source.data;
  const groups = new Map<string, string[]>();
  for (const { id } of changeGroups) {
    if (groups.has(id)) {
      return undefined;
    }
    groups.set(id, []);
  }
  const owners = new Map<string, string>();
  for (const { id, changeGroupId } of chunks) {
    const ref = `chunk:${id}`;
    if (owners.has(ref)) {
      return undefined;
    }
    owners.set(ref, changeGroupId);
    groups.get(changeGroupId)?.push(ref);
  }
  const placements = new Map<string, SavedItemPlacement>();
  for (const [id, evidence] of groups) {
    if (!evidence.length) {
      continue;
    }
    const changes = productDiff?.changes ?? [];
    const assumptions = changes
      .filter((change) => change.groupIds.includes(id))
      .map((change) => change.when);
    placements.set(id, {
      revision,
      target: { kind: SavedItemTargetKinds.QUESTION, id },
      evidence,
      assumptions,
    });
  }
  return {
    revision,
    placements,
    chunks: owners,
    carried: new Set(row.carriedChunkIds?.map((id) => `chunk:${id}`)),
  };
}

export async function readQuestionPlacement(
  tx: Tx,
  scope: RowScope,
  briefId: BriefRowId,
  target: SavedItemTarget,
): Promise<SavedItemPlacement | undefined> {
  const scoped = scope.matchesChild(brief.installationId, brief.pullRequestId);
  const [row] = await tx
    .select({
      baseSha: brief.baseSha,
      headSha: brief.headSha,
      headIndex: brief.headIndex,
      body: brief.body,
      anchorState: brief.anchorState,
      carriedChunkIds: brief.carriedChunkIds,
    })
    .from(brief)
    .where(and(scoped, eq(brief.id, briefId)))
    .for("share");
  if (!row || target.kind !== SavedItemTargetKinds.QUESTION) {
    return undefined;
  }
  return readSource(row)?.placements.get(target.id);
}

export function followQuestion(
  from: SavedItemPlacement,
  source: QuestionSource,
): SavedItemPlacement | undefined {
  const first = from.evidence[0];
  if (first === undefined) {
    return undefined;
  }
  const owner = source.chunks.get(first);
  if (
    !from.evidence.every(
      (ref) => source.carried.has(ref) && source.chunks.get(ref) === owner,
    )
  ) {
    return undefined;
  }
  const destination =
    owner === undefined ? undefined : source.placements.get(owner);
  if (!destination) {
    return undefined;
  }
  // A merge may add code to the group. Keep the reviewer's narrower question.
  return { ...destination, evidence: from.evidence };
}

export interface QuestionChain {
  readonly pullRequestId: PullRequestRowId;
  readonly start: number;
  readonly end: number;
}

export async function verifyQuestions(
  tx: Tx,
  scope: RowScope,
  chain: QuestionChain,
): Promise<QuestionSource[]> {
  if (chain.end - chain.start >= MAX_CHAIN_LENGTH) {
    return [];
  }
  const scoped = scope.matchesChild(brief.installationId, brief.pullRequestId);
  const rows = await tx
    .select({
      baseSha: brief.baseSha,
      headSha: brief.headSha,
      headIndex: brief.headIndex,
      body: brief.body,
      anchorState: brief.anchorState,
      carriedChunkIds: brief.carriedChunkIds,
    })
    .from(brief)
    .where(
      and(
        scoped,
        eq(brief.pullRequestId, chain.pullRequestId),
        gte(brief.headIndex, chain.start),
        lte(brief.headIndex, chain.end),
      ),
    )
    .orderBy(asc(brief.headIndex))
    .limit(MAX_CHAIN_LENGTH);
  const first = rows[0];
  const original = first && readSource(first);
  if (!original || original.revision.headIndex !== chain.start) {
    return [];
  }
  const sources = [original];
  let previous = original.revision;

  for (const row of rows.slice(1)) {
    if (
      row.anchorState !== AnchorStates.ANCHORED ||
      row.headSha === previous.headSha ||
      row.headIndex !== previous.headIndex + 1
    ) {
      break;
    }
    const source = readSource(row);
    if (!source) {
      break;
    }
    sources.push(source);
    previous = source.revision;
  }
  return sources;
}
