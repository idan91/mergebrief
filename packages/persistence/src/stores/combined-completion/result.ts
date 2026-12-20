import { createHash } from "node:crypto";
import { and, eq, gt, inArray, lte, sql } from "drizzle-orm";
import { CombinedModels, type CombinedAnswer } from "types/combined";
import { Efforts, Providers } from "types/generator-config";
import { DiffSides } from "types/comments";
import type { Result } from "types/utils";
import type { Tx } from "../../db/handle";
import { brief } from "../../schema/brief";
import { githubGrant } from "../../schema/github-grant";
import { combinedAttempt, combinedObservation } from "../../schema/combined";
import {
  ObservationSchema,
  StoredResultSchema,
  type StoredCombinedResult,
} from "../combined-history/schemas";
import type { StoredCombinedRequest } from "../combined-request/types";
import type { RowScope } from "../scope";
import {
  CombinedCompletionReasons,
  type CombinedCompletionReason,
} from "./types";

// A newer head may exist. Only the original Brief and grant authorise this answer.
async function canStoreResult(
  tx: Tx,
  scope: RowScope,
  request: StoredCombinedRequest,
) {
  const { reviewerId, grantId, pullRequestId, briefId, inputs } = request;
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
  if (!grant) {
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
  // Recapture after erasure can recreate the digest. Compare database timestamps at full precision.
  const started = tx
    .select({ at: combinedAttempt.createdAt })
    .from(combinedAttempt)
    .where(
      and(
        scope.matchesChild(
          combinedAttempt.installationId,
          combinedAttempt.pullRequestId,
        ),
        eq(combinedAttempt.id, request.id),
      ),
    );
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
        lte(combinedObservation.createdAt, started),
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
): Promise<Result<string, CombinedCompletionReason>> {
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
  } = request.inputs;
  const result = StoredResultSchema.safeParse({
    mergeBaseSha,
    briefDigest,
    packetDigest,
    configurationDigest,
    promptDigest,
    filterDigest,
    provider: Providers.OPENAI,
    model: CombinedModels.ASTRA,
    effort: Efforts.MEDIUM,
    sources,
    answer,
  });
  if (!result.success) {
    return { ok: false, error: CombinedCompletionReasons.VALIDATION };
  }
  for (const outcome of result.data.answer.outcomes) {
    for (const passage of [outcome.first, ...outcome.related]) {
      const expected =
        passage.side === DiffSides.OLD ? mergeBaseSha : request.inputs.headSha;
      if (passage.ref !== expected) {
        return { ok: false, error: CombinedCompletionReasons.VALIDATION };
      }
    }
  }
  return { ok: true, value: JSON.stringify(result.data) };
}
