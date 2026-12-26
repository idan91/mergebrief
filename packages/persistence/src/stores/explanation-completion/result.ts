import { createHash } from "node:crypto";
import { and, eq, gt, inArray, sql } from "drizzle-orm";
import type { ExplanationAnswer } from "types/explanation";
import { DiffSides } from "types/comments";
import type { Result } from "types/utils";
import type { Tx } from "../../db/handle";
import { brief } from "../../schema/brief";
import { githubGrant } from "../../schema/github-grant";
import { explanationObservation } from "../../schema/explanation";
import { ExplanationOrigins } from "../../types";
import {
  ObservationSchema,
  StoredResultSchema,
  type StoredExplanationResult,
} from "../explanation-history/schemas";
import type {
  ExplanationCaller,
  StoredExplanationRequest,
} from "../explanation-request/types";
import type { RowScope } from "../scope";
import {
  ExplanationCompletionReasons,
  ExplanationRejections,
  type ExplanationFailure,
} from "./types";

async function lockGrant(tx: Tx, caller: ExplanationCaller) {
  if (caller.origin === ExplanationOrigins.AUTOMATIC) {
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
  request: StoredExplanationRequest,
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
  request: StoredExplanationRequest,
) {
  const { inputs, pullRequestId, briefId } = request;
  const scoped = scope.matchesChild(
    explanationObservation.installationId,
    explanationObservation.pullRequestId,
  );
  // Transaction timestamps cannot distinguish an erased observation from a later recapture.
  if (request.sourceIds.length !== inputs.sources.length) {
    return undefined;
  }
  const versions = inputs.sources.map((source) => source.version);
  const rows = await tx
    .select({
      key: explanationObservation.sourceKey,
      version: explanationObservation.sourceVersion,
      body: explanationObservation.body,
      observedAt: explanationObservation.createdAt,
    })
    .from(explanationObservation)
    .where(
      and(
        scoped,
        eq(explanationObservation.pullRequestId, pullRequestId),
        eq(explanationObservation.briefId, briefId),
        inArray(explanationObservation.sourceVersion, versions),
        inArray(explanationObservation.id, request.sourceIds.map(BigInt)),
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
    const identity: StoredExplanationResult["sources"][number] = {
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
  request: StoredExplanationRequest,
  answer: ExplanationAnswer,
): Promise<Result<string, ExplanationFailure>> {
  if (!(await canStoreResult(tx, scope, request))) {
    return { ok: false, error: ExplanationCompletionReasons.DENIED };
  }
  const sources = await readSources(tx, scope, request);
  if (!sources) {
    return { ok: false, error: ExplanationCompletionReasons.DENIED };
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
    return { ok: false, error: ExplanationRejections.UNSTORABLE_ANSWER };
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
      return { ok: false, error: ExplanationRejections.WRONG_REVISION };
    }
  }
  return { ok: true, value: JSON.stringify(result.data) };
}
