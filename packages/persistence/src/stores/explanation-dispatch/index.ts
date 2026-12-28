import { randomUUID } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import { readAttempt } from "../explanation-request";
import { readStoredTokens } from "brief-core/explanation-packet";
import {
  countExplanationRuns,
  quoteExplanation,
  type ExplanationPolicyRoute,
} from "brief-core/explanation-policy";
import { and, eq, isNull } from "drizzle-orm";
import { ExplanationAttemptStates } from "types/explanation";
import { internal, type AppDatabase, type Tx } from "../../db/handle";
import { explanationAttempt } from "../../schema/explanation";
import { generationAttempt } from "../../schema/generation-attempt";
import { ChargeOutcomes, GenerationKinds } from "../../types";
import { matchesCaller } from "../explanation-request/caller";
import { checkRequest } from "../explanation-request/eligibility";
import type { StoredExplanationRequest } from "../explanation-request/types";
import { chargeRow, lockInstanceCap } from "../generation";
import { resolveScope, type RowScope } from "../scope";
import {
  hasActiveCaller,
  hasActiveConnection,
  lockPolicy,
  stillAuthorized,
} from "./access";
import { readChargeDay, type ChargeDay } from "../charge-day";
import {
  ExplanationDispatchRefusals,
  type ExplanationDispatchResult,
} from "./types";

const REFUSED = {
  ok: false,
  error: ExplanationDispatchRefusals.REFUSED,
} as const;

function waiting(
  scope: RowScope,
  request: StoredExplanationRequest,
  measurementId?: string,
) {
  return and(
    scope.matchesChild(
      explanationAttempt.installationId,
      explanationAttempt.pullRequestId,
    ),
    eq(explanationAttempt.id, request.id),
    eq(explanationAttempt.pullRequestId, request.pullRequestId),
    eq(explanationAttempt.briefId, request.briefId),
    matchesCaller(request.caller),
    eq(explanationAttempt.requestKey, request.requestKey),
    eq(explanationAttempt.state, ExplanationAttemptStates.WAITING),
    measurementId === undefined
      ? isNull(explanationAttempt.runId)
      : eq(explanationAttempt.runId, measurementId),
  );
}

async function reserve(
  tx: Tx,
  request: StoredExplanationRequest,
  day: ChargeDay,
  route: ExplanationPolicyRoute,
  measurementId?: string,
): Promise<ExplanationDispatchResult> {
  const { inputs, pullRequestId } = request;
  const scope = resolveScope(request.ctx);
  const target = {
    pullRequestId,
    headSha: inputs.headSha,
    baselineSha: null,
    kind: GenerationKinds.BRIEF,
  } as const;
  const charge = await chargeRow(tx, scope, {
    from: day.from,
    to: day.to,
    target,
    settingsRevision: BigInt(inputs.settingsRevision),
    runModel: route,
    units: countExplanationRuns(inputs.parts),
  });
  if (!charge.ok) {
    return REFUSED;
  }
  if (charge.value.kind !== ChargeOutcomes.CHARGED) {
    return { ok: false, error: ExplanationDispatchRefusals.BUDGET };
  }
  const { runId } = charge.value;
  await tx
    .update(generationAttempt)
    .set({ startedAt: day.at, recordedAt: day.at })
    .where(eq(generationAttempt.runId, runId));
  const [claimed] = await tx
    .update(explanationAttempt)
    .set({
      state: ExplanationAttemptStates.DISPATCHING,
      runId,
      dispatchedAt: day.at,
    })
    .where(waiting(scope, request, measurementId))
    .returning({ id: explanationAttempt.id });
  if (!claimed) {
    throw new Error("Explanation reservation lost");
  }
  return { ok: true, value: runId };
}

async function lockAuthorizedRequest(
  tx: Tx,
  request: StoredExplanationRequest,
  measurementId?: string,
  mergedAtRead?: boolean,
) {
  const scope = resolveScope(request.ctx);
  const { inputs } = request;
  // Match logout and token revocation: lock the caller before its grant.
  if (!(await hasActiveCaller(tx, request))) {
    return undefined;
  }
  const policy = await lockPolicy(tx, request);
  const { route } = inputs;
  if (!policy || !isDeepStrictEqual(policy.route, route)) {
    return undefined;
  }
  if (!(await hasActiveConnection(tx, inputs.connectionId, route.provider))) {
    return undefined;
  }
  const checked = await checkRequest(tx, scope, request, mergedAtRead);
  if (typeof checked === "string") {
    return undefined;
  }
  // An older webhook can leave even a conflicting head intact after the worker read an open PR.
  const mergedSinceRead = checked.merged && mergedAtRead === false;
  if (mergedSinceRead) {
    return undefined;
  }
  if (!isDeepStrictEqual(checked.sourceIds, request.sourceIds)) {
    return undefined;
  }
  const [row] = await tx
    .select({ id: explanationAttempt.id })
    .from(explanationAttempt)
    .where(waiting(scope, request, measurementId))
    .for("update");
  if (!row) {
    return undefined;
  }
  const stored = await readAttempt(tx, scope, row.id);
  if (!isDeepStrictEqual(stored, request)) {
    return undefined;
  }
  return policy;
}

/** While waiting, run_id fences the count only. Reservation replaces it with the charged run id. */
export async function claimExplanationMeasurement(
  handle: AppDatabase,
  request: StoredExplanationRequest,
): Promise<string | undefined> {
  const scope = resolveScope(request.ctx);
  return internal(handle).transaction(async (tx) => {
    const policy = await lockAuthorizedRequest(tx, request);
    if (!policy || !(await stillAuthorized(tx, request))) {
      return undefined;
    }
    const [claimed] = await tx
      .update(explanationAttempt)
      .set({ runId: randomUUID() })
      .where(waiting(scope, request))
      .returning({ id: explanationAttempt.runId });
    return claimed?.id ?? undefined;
  });
}

/** Each provider count sends source while the attempt is still waiting. */
export async function canMeasureExplanation(
  handle: AppDatabase,
  request: StoredExplanationRequest,
  measurementId: string,
  mergedAtRead = false,
): Promise<boolean> {
  return internal(handle).transaction(async (tx) => {
    const policy = await lockAuthorizedRequest(
      tx,
      request,
      measurementId,
      mergedAtRead,
    );
    if (!policy) {
      return false;
    }
    return stillAuthorized(tx, request);
  });
}

/** Only the caller receiving the committed run id may send, and no more requests than the inputs count. */
export async function dispatchExplanation(
  handle: AppDatabase,
  request: StoredExplanationRequest,
  measurementId?: string,
  isWanted: () => boolean = () => true,
  mergedAtRead = false,
): Promise<ExplanationDispatchResult> {
  const { inputs } = request;
  return internal(handle).transaction(async (tx) => {
    const policy = await lockAuthorizedRequest(
      tx,
      request,
      measurementId,
      mergedAtRead,
    );
    if (!policy) {
      return REFUSED;
    }
    // Do not block unrelated generation while waiting for a grant refresh.
    await lockInstanceCap(tx);
    if (!(await stillAuthorized(tx, request))) {
      return REFUSED;
    }
    const day = await readChargeDay(tx);
    if (day.at >= request.expiresAt) {
      return REFUSED;
    }
    const { route, inputTokens, parts } = inputs;
    const tokens = readStoredTokens(route.provider, inputTokens);
    const quote = quoteExplanation(policy, tokens, parts);
    if (
      !quote.ok ||
      quote.value.timeoutMs !== inputs.timeoutMs ||
      quote.value.maxOutputTokens !== inputs.maxOutputTokens
    ) {
      return REFUSED;
    }
    // The worker deadline can pass while this transaction waits for the cap lock.
    if (!isWanted()) {
      return REFUSED;
    }
    return reserve(tx, request, day, route, measurementId);
  });
}
