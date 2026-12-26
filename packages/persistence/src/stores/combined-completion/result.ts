import { createHash } from "node:crypto";
import { and, eq, gt, inArray, sql } from "drizzle-orm";
import type { CombinedAnswer } from "types/combined";
import { DiffSides } from "types/comments";
import type { Result } from "types/utils";
import type { Tx } from "../../db/handle";
import { brief } from "../../schema/brief";
import { githubGrant } from "../../schema/github-grant";
import { combinedObservation } from "../../schema/combined";
import { CombinedOrigins } from "../../types";
import {
  ObservationSchema,
  StoredResultSchema,
  type StoredCombinedResult,
} from "../combined-history/schemas";
import type {
  CombinedCaller,
  StoredCombinedRequest,
} from "../combined-request/types";
import type { RowScope } from "../scope";
import {
  CombinedCompletionReasons,
  CombinedRejections,
  type CombinedFailure,
} from "./types";

async function lockGrant(tx: Tx, caller: CombinedCaller) {
  if (caller.origin === CombinedOrigins.AUTOMATIC) {
    return true;
  }
  const { grantId, reviewerId } = caller;
  const [grant] = await tx
    .select({ id: githubGrant.id })
    .from(githubGrant)
    .where(
      and(
        eq(githubGrant.id, grantId),
        eq(githubGrant.userId, reviewerId),
        gt(githubGrant.refreshExpiresAt, sql`clock_timestamp()`),
      ),
    )
    .for("share");
  return Boolean(grant);
}

// A newer head may exist. Only the original Brief and caller authorise this answer.
async function canStoreResult(
  tx: Tx,
  scope: RowScope,
  request: StoredCombinedRequest,
) {
  const { caller, pullRequestId, briefId, inputs } = request;
  if (!(await lockGrant(tx, caller))) {
    return false;
  }
  const scoped = scope.matchesChild(brief.installationId, brief.pullRequestId);
  const [row] = await tx
    .select({ body: brief.body })
    .from(brief)
    .where(
      and(
        scoped,
        eq(brief.pullRequestId, pullRequestId),
        eq(brief.id, briefId),
        eq(brief.baseSha, inputs.baseSha),
        eq(brief.headSha, inputs.headSha),
      ),
    )
    .for("share");
  if (!row) {
    return false;
  }
  const digest = createHash("sha256").update(row.body).digest("hex");
  return digest === inputs.briefDigest;
}

async function readSources(
  tx: Tx,
  scope: RowScope,
  request: StoredCombinedRequest,
) {
  const { inputs, pullRequestId, briefId } = request;
  const scoped = scope.matchesChild(
    combinedObservation.installationId,
    combinedObservation.pullRequestId,
  );
  // Transaction timestamps cannot distinguish an erased observation from a later recapture.
  if (request.sourceIds.length !== inputs.sources.length) {
    return undefined;
  }
  const versions = inputs.sources.map((source) => source.version);
  const rows = await tx
    .select({
      key: combinedObservation.sourceKey,
      version: combinedObservation.sourceVersion,
      body: combinedObservation.body,
      observedAt: combinedObservation.createdAt,
    })
    .from(combinedObservation)
    .where(
      and(
        scoped,
        eq(combinedObservation.pullRequestId, pullRequestId),
        eq(combinedObservation.briefId, briefId),
        inArray(combinedObservation.sourceVersion, versions),
        inArray(combinedObservation.id, request.sourceIds.map(BigInt)),
      ),
    )
    .for("share");
  const sources = [];
  for (const source of inputs.sources) {
    const row = rows.find(
      (item) =>
        item.key === source.reference && item.version === source.version,
    );
    if (!row) {
      return undefined;
    }
    const observation = ObservationSchema.safeParse(JSON.parse(row.body));
    const matches =
      observation.success &&
      observation.data.kind === source.kind &&
      observation.data.reference === source.reference;
    if (!matches) {
      return undefined;
    }
    const identity: StoredCombinedResult["sources"][number] = {
      ...source,
      observedAt: row.observedAt.toISOString(),
    };
    if (observation.data.limited) {
      identity.limitation = "limited";
    }
    sources.push(identity);
  }
  return sources;
}

export async function buildResult(
  tx: Tx,
  scope: RowScope,
  request: StoredCombinedRequest,
  answer: CombinedAnswer,
): Promise<Result<string, CombinedFailure>> {
  if (!(await canStoreResult(tx, scope, request))) {
    return { ok: false, error: CombinedCompletionReasons.DENIED };
  }
  const sources = await readSources(tx, scope, request);
  if (!sources) {
    return { ok: false, error: CombinedCompletionReasons.DENIED };
  }
  const {
    mergeBaseSha,
    briefDigest,
    packetDigest,
    configurationDigest,
    promptDigest,
    filterDigest,
    route,
  } = request.inputs;
  const result = StoredResultSchema.safeParse({
    mergeBaseSha,
    briefDigest,
    packetDigest,
    configurationDigest,
    promptDigest,
    filterDigest,
    ...route,
    sources,
    answer,
  });
  if (!result.success) {
    return { ok: false, error: CombinedRejections.UNSTORABLE_ANSWER };
  }
  const { outcomes, smaller = [] } = result.data.answer;
  const passages = [
    ...outcomes.flatMap(({ first, related }) => [first, ...related]),
    ...smaller.map(({ passage }) => passage),
  ];
  for (const passage of passages) {
    const expected =
      passage.side === DiffSides.OLD ? mergeBaseSha : request.inputs.headSha;
    if (passage.ref !== expected) {
      return { ok: false, error: CombinedRejections.WRONG_REVISION };
    }
  }
  return { ok: true, value: JSON.stringify(result.data) };
}
