import { isDeepStrictEqual } from "node:util";
import { and, eq, inArray, isNull, sql, type SQL } from "drizzle-orm";
import { CombinedAttemptStates } from "types/combined";
import { internal, type AppDatabase, type Tx } from "../../db/handle";
import { combinedAttempt, combinedResult } from "../../schema/combined";
import { pullRequest } from "../../schema/pull-request";
import { hasActiveCaller } from "../combined-dispatch/access";
import { RESULT_VERSION } from "../combined-history";
import { StoredRequestSchema } from "../combined-request/schemas";
import type { StoredCombinedRequest } from "../combined-request/types";
import { resolveScope, type RowScope } from "../scope";
import { buildResult } from "./result";
import { BilledMicrosSchema, RunIdSchema, UsageSchema } from "./schemas";
import { readFailure } from "./reasons";
import {
  CombinedCompletionReasons,
  type CombinedCompletion,
  type FinishedCombined,
} from "./types";

async function lockAttempt(
  tx: Tx,
  scope: RowScope,
  request: StoredCombinedRequest,
  stage: SQL | undefined,
) {
  const { pullRequestId, briefId, reviewerId, requestKey, repoId, prNumber } =
    request;
  const [parent] = await tx
    .select({ unreachable: pullRequest.githubUnreachableAt })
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
      combinedAttempt.installationId,
      combinedAttempt.pullRequestId,
    ),
    eq(combinedAttempt.id, request.id),
    eq(combinedAttempt.pullRequestId, pullRequestId),
    eq(combinedAttempt.briefId, briefId),
    eq(combinedAttempt.reviewerId, reviewerId),
    eq(combinedAttempt.requestKey, requestKey),
    stage,
  );
  const [row] = await tx
    .select({ inputs: combinedAttempt.inputs })
    .from(combinedAttempt)
    .where(owned)
    .for("update");
  if (!row) {
    return undefined;
  }
  const parsed = StoredRequestSchema.safeParse(JSON.parse(row.inputs));
  const matches =
    parsed.success &&
    isDeepStrictEqual(parsed.data.sourceIds, request.sourceIds) &&
    isDeepStrictEqual(parsed.data.credential, request.credential) &&
    parsed.data.grantId === request.grantId &&
    parsed.data.expiresAt === request.expiresAt.toISOString() &&
    isDeepStrictEqual(parsed.data.inputs, request.inputs);
  if (!matches) {
    return undefined;
  }
  return { owned, reachable: parent.unreachable === null };
}

export async function markCombinedValidating(
  handle: AppDatabase,
  request: StoredCombinedRequest,
  runId: string,
): Promise<boolean> {
  if (!RunIdSchema.safeParse(runId).success) {
    return false;
  }
  const scope = resolveScope(request.ctx);
  const db = internal(handle);
  const stage = and(
    eq(combinedAttempt.runId, runId),
    eq(combinedAttempt.state, CombinedAttemptStates.DISPATCHING),
  );
  return db.transaction(async (tx) => {
    const attempt = await lockAttempt(tx, scope, request, stage);
    if (!attempt) {
      return false;
    }
    await tx
      .update(combinedAttempt)
      .set({ state: CombinedAttemptStates.VALIDATING })
      .where(attempt.owned);
    return true;
  });
}

function matchStage(
  { runId, state }: CombinedCompletion,
  measurementId?: string,
) {
  if (runId === undefined) {
    if (state !== CombinedAttemptStates.FAILED) {
      return undefined;
    }
    return and(
      measurementId === undefined
        ? isNull(combinedAttempt.runId)
        : eq(combinedAttempt.runId, measurementId),
      eq(combinedAttempt.state, CombinedAttemptStates.WAITING),
    );
  }
  const terminal =
    state === CombinedAttemptStates.FAILED ||
    state === CombinedAttemptStates.UNCERTAIN ||
    state === CombinedAttemptStates.COMPLETED;
  if (!terminal || !RunIdSchema.safeParse(runId).success) {
    return undefined;
  }
  return and(
    eq(combinedAttempt.runId, runId),
    inArray(combinedAttempt.state, [
      CombinedAttemptStates.DISPATCHING,
      CombinedAttemptStates.VALIDATING,
    ]),
  );
}

function readUsage(outcome: CombinedCompletion) {
  if (outcome.runId === undefined) {
    return {};
  }
  const usage = UsageSchema.safeParse(outcome.usage);
  const billed = BilledMicrosSchema.safeParse(outcome.billedMicros);
  return {
    inputTokens: usage.data?.inputTokens,
    outputTokens: usage.data?.outputTokens,
    billedMicros: billed.data,
  };
}

async function prepareCompletion(
  tx: Tx,
  scope: RowScope,
  request: StoredCombinedRequest,
  outcome: CombinedCompletion,
  reachable: boolean,
) {
  if (outcome.state !== CombinedAttemptStates.COMPLETED) {
    const { reason } = outcome;
    if (reason === undefined) {
      return { state: outcome.state };
    }
    const failure =
      readFailure(reason) ?? CombinedCompletionReasons.UNAVAILABLE;
    return { state: outcome.state, failure };
  }
  if (!reachable) {
    return {
      state: CombinedAttemptStates.FAILED,
      failure: CombinedCompletionReasons.DENIED,
    };
  }
  const result = await buildResult(tx, scope, request, outcome.answer);
  if (!result.ok) {
    return { state: CombinedAttemptStates.FAILED, failure: result.error };
  }
  return { state: CombinedAttemptStates.COMPLETED, body: result.value };
}

export async function finishCombined(
  handle: AppDatabase,
  request: StoredCombinedRequest,
  outcome: CombinedCompletion,
  measurementId?: string,
): Promise<FinishedCombined | undefined> {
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
    const authorized =
      outcome.state !== CombinedAttemptStates.COMPLETED ||
      (await hasActiveCaller(tx, request));
    const { state, failure, body } = await prepareCompletion(
      tx,
      scope,
      request,
      outcome,
      attempt.reachable && authorized,
    );
    await tx
      .update(combinedAttempt)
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
        await tx.insert(combinedResult).values({
          installationId: scope.installationId,
          pullRequestId: request.pullRequestId,
          briefId: request.briefId,
          attemptId: request.id,
          bodyVersion: RESULT_VERSION,
          body,
        });
      } catch {
        // Drizzle includes the full answer in the failed query parameters.
        throw new Error("Combined result write failed");
      }
    }
    return failure ? { state, failure } : { state };
  });
}
