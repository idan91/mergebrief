import { isDeepStrictEqual } from "node:util";
import { and, eq, inArray, isNull, sql, type SQL } from "drizzle-orm";
import { PrStates } from "types/pull-requests";
import { ExplanationAttemptStates } from "types/explanation";
import { internal, type AppDatabase, type Tx } from "../../db/handle";
import {
  explanationAttempt,
  explanationResult,
} from "../../schema/explanation";
import { pullRequest } from "../../schema/pull-request";
import { ExplanationOrigins } from "../../types";
import { addExplanationJob } from "../queue";
import {
  hasActiveCaller,
  stillAuthorized,
} from "../explanation-dispatch/access";
import { RESULT_VERSION } from "../explanation-history";
import {
  matchesCaller,
  readStoredRequest,
} from "../explanation-request/caller";
import type { StoredExplanationRequest } from "../explanation-request/types";
import { resolveScope, type RowScope } from "../scope";
import { buildResult } from "./result";
import { RunIdSchema, UsageSchema } from "./schemas";
import { readFailure } from "./reasons";
import {
  ExplanationCompletionReasons,
  type ExplanationCompletion,
  type FinishedExplanation,
} from "./types";

async function lockAttempt(
  tx: Tx,
  scope: RowScope,
  request: StoredExplanationRequest,
  stage: SQL | undefined,
) {
  const { pullRequestId, briefId, caller, requestKey, repoId, prNumber } =
    request;
  const [parent] = await tx
    .select({
      unreachable: pullRequest.githubUnreachableAt,
      state: pullRequest.state,
      repoSlug: pullRequest.repoSlug,
      headSha: pullRequest.githubHeadSha,
      baseSha: pullRequest.baseSha,
    })
    .from(pullRequest)
    .where(
      and(
        scope.matchesPullRequest(),
        eq(pullRequest.id, pullRequestId),
        eq(pullRequest.repoId, repoId),
        eq(pullRequest.prNumber, prNumber),
      ),
    )
    .for("share");
  if (!parent || !stage) {
    return undefined;
  }

  const owned = and(
    scope.matchesChild(
      explanationAttempt.installationId,
      explanationAttempt.pullRequestId,
    ),
    eq(explanationAttempt.id, request.id),
    eq(explanationAttempt.pullRequestId, pullRequestId),
    eq(explanationAttempt.briefId, briefId),
    matchesCaller(caller),
    eq(explanationAttempt.requestKey, requestKey),
    stage,
  );
  const [row] = await tx
    .select({
      origin: explanationAttempt.origin,
      reviewerId: explanationAttempt.reviewerId,
      inputs: explanationAttempt.inputs,
    })
    .from(explanationAttempt)
    .where(owned)
    .for("update");
  if (!row) {
    return undefined;
  }
  const { sourceIds, expiresAt, inputs } = request;
  const queued = { caller, sourceIds, inputs, expiresAt };
  if (!isDeepStrictEqual(readStoredRequest(row), queued)) {
    return undefined;
  }
  const reachable = parent.unreachable === null;
  const renamed =
    reachable &&
    parent.state === PrStates.MERGED &&
    parent.repoSlug !== null &&
    parent.repoSlug !== request.repoSlug &&
    parent.headSha === inputs.headSha &&
    parent.baseSha === inputs.baseSha;
  return { owned, reachable, renamed };
}

export async function markExplanationValidating(
  handle: AppDatabase,
  request: StoredExplanationRequest,
  runId: string,
): Promise<boolean> {
  if (!RunIdSchema.safeParse(runId).success) {
    return false;
  }
  const scope = resolveScope(request.ctx);
  const db = internal(handle);
  const stage = and(
    eq(explanationAttempt.runId, runId),
    eq(explanationAttempt.state, ExplanationAttemptStates.DISPATCHING),
  );
  return db.transaction(async (tx) => {
    const attempt = await lockAttempt(tx, scope, request, stage);
    if (!attempt) {
      return false;
    }
    await tx
      .update(explanationAttempt)
      .set({ state: ExplanationAttemptStates.VALIDATING })
      .where(attempt.owned);
    return true;
  });
}

function matchStage(
  { runId, state }: ExplanationCompletion,
  measurementId?: string,
) {
  if (runId === undefined) {
    if (state !== ExplanationAttemptStates.FAILED) {
      return undefined;
    }
    return and(
      measurementId === undefined
        ? isNull(explanationAttempt.runId)
        : eq(explanationAttempt.runId, measurementId),
      eq(explanationAttempt.state, ExplanationAttemptStates.WAITING),
    );
  }
  const terminal =
    state === ExplanationAttemptStates.FAILED ||
    state === ExplanationAttemptStates.UNCERTAIN ||
    state === ExplanationAttemptStates.COMPLETED;
  if (!terminal || !RunIdSchema.safeParse(runId).success) {
    return undefined;
  }
  return and(
    eq(explanationAttempt.runId, runId),
    inArray(explanationAttempt.state, [
      ExplanationAttemptStates.DISPATCHING,
      ExplanationAttemptStates.VALIDATING,
    ]),
  );
}

function readUsage(outcome: ExplanationCompletion) {
  if (outcome.runId === undefined) {
    return {};
  }
  const usage = UsageSchema.safeParse(outcome.usage);
  return {
    inputTokens: usage.data?.inputTokens,
    outputTokens: usage.data?.outputTokens,
  };
}

async function prepareCompletion(
  tx: Tx,
  scope: RowScope,
  request: StoredExplanationRequest,
  outcome: ExplanationCompletion,
  reachable: boolean,
) {
  if (outcome.state !== ExplanationAttemptStates.COMPLETED) {
    const { reason } = outcome;
    if (reason === undefined) {
      return { state: outcome.state };
    }
    const failure =
      readFailure(reason) ?? ExplanationCompletionReasons.UNAVAILABLE;
    return { state: outcome.state, failure };
  }
  if (!reachable) {
    return {
      state: ExplanationAttemptStates.FAILED,
      failure: ExplanationCompletionReasons.DENIED,
    };
  }
  const result = await buildResult(tx, scope, request, outcome.answer);
  if (!result.ok) {
    return { state: ExplanationAttemptStates.FAILED, failure: result.error };
  }
  return { state: ExplanationAttemptStates.COMPLETED, body: result.value };
}

export async function finishExplanation(
  handle: AppDatabase,
  request: StoredExplanationRequest,
  outcome: ExplanationCompletion,
  measurementId?: string,
): Promise<FinishedExplanation | undefined> {
  const stage = matchStage(outcome, measurementId);
  if (!stage) {
    return undefined;
  }
  const scope = resolveScope(request.ctx);
  const db = internal(handle);
  return db.transaction(async (tx) => {
    const attempt = await lockAttempt(tx, scope, request, stage);
    if (!attempt) {
      return undefined;
    }
    // A rename can invalidate a worker's reader after another reviewer joined.
    // Rebind only unsent work, under its original caller and deadline.
    const lostReader =
      outcome.runId === undefined &&
      (outcome.reason === ExplanationCompletionReasons.STALE ||
        outcome.reason === ExplanationCompletionReasons.UNAVAILABLE);
    const retryRename =
      lostReader &&
      attempt.renamed &&
      request.caller.origin === ExplanationOrigins.REVIEWER &&
      request.expiresAt.getTime() > Date.now();
    const requeue = retryRename && (await stillAuthorized(tx, request));
    if (requeue) {
      await tx
        .update(explanationAttempt)
        .set({ runId: null })
        .where(attempt.owned);
      await addExplanationJob(
        tx,
        { id: request.id, requiresCurrentWorker: true },
        request.caller.origin,
      );
      return undefined;
    }

    const authorized =
      outcome.state !== ExplanationAttemptStates.COMPLETED ||
      (await hasActiveCaller(tx, request));
    const { state, failure, body } = await prepareCompletion(
      tx,
      scope,
      request,
      outcome,
      attempt.reachable && authorized,
    );
    await tx
      .update(explanationAttempt)
      .set({
        state,
        runId: outcome.runId ?? null,
        failure,
        completedAt: sql`clock_timestamp()`,
        ...readUsage(outcome),
      })
      .where(attempt.owned);
    if (body !== undefined) {
      try {
        await tx.insert(explanationResult).values({
          installationId: scope.installationId,
          pullRequestId: request.pullRequestId,
          briefId: request.briefId,
          attemptId: request.id,
          bodyVersion: RESULT_VERSION,
          body,
        });
      } catch {
        // Drizzle includes the full answer in the failed query parameters.
        throw new Error("Explanation result write failed");
      }
    }
    return failure ? { state, failure } : { state };
  });
}
