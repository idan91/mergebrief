import { randomUUID } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import { readAttempt } from "../combined-request";
import {
  COMBINED_SETTING_KEYS,
  quoteCombined,
  readCombinedPolicy,
  type CombinedPolicyRoute,
} from "brief-core/combined-policy";
import { and, eq, isNull, inArray } from "drizzle-orm";
import { CombinedAttemptStates } from "types/combined";
import { internal, type AppDatabase, type Tx } from "../../db/handle";
import { combinedAttempt } from "../../schema/combined";
import { generationAttempt } from "../../schema/generation-attempt";
import { instanceRevision } from "../../schema/instance-revision";
import { instanceSetting } from "../../schema/instance-setting";
import { ChargeOutcomes, GenerationKinds } from "../../types";
import { checkRequest } from "../combined-request/eligibility";
import type { StoredCombinedRequest } from "../combined-request/types";
import { chargeRow, lockInstanceCap } from "../generation";
import { resolveScope, type RowScope } from "../scope";
import {
  hasActiveCaller,
  hasActiveConnection,
  stillAuthorized,
} from "./access";
import { readChargeDay, type ChargeDay } from "./charge-day";

async function lockPolicy(tx: Tx, request: StoredCombinedRequest) {
  const [revision] = await tx.select().from(instanceRevision).for("share");
  if (revision?.revision.toString() !== request.inputs.settingsRevision) {
    return undefined;
  }
  const rows = await tx
    .select({ key: instanceSetting.key, value: instanceSetting.value })
    .from(instanceSetting)
    .where(inArray(instanceSetting.key, COMBINED_SETTING_KEYS))
    .for("share");
  const settings = new Map<string, unknown>();
  for (const row of rows) {
    if (row.value !== null) {
      settings.set(row.key, JSON.parse(row.value));
    }
  }
  return readCombinedPolicy(settings, {
    repoId: String(request.repoId),
    installed: resolveScope(request.ctx).installationId !== null,
  });
}

function waiting(
  scope: RowScope,
  request: StoredCombinedRequest,
  measurementId?: string,
) {
  return and(
    scope.matchesChild(
      combinedAttempt.installationId,
      combinedAttempt.pullRequestId,
    ),
    eq(combinedAttempt.id, request.id),
    eq(combinedAttempt.pullRequestId, request.pullRequestId),
    eq(combinedAttempt.briefId, request.briefId),
    eq(combinedAttempt.reviewerId, request.reviewerId),
    eq(combinedAttempt.requestKey, request.requestKey),
    eq(combinedAttempt.state, CombinedAttemptStates.WAITING),
    measurementId === undefined
      ? isNull(combinedAttempt.runId)
      : eq(combinedAttempt.runId, measurementId),
  );
}

async function reserve(
  tx: Tx,
  request: StoredCombinedRequest,
  day: ChargeDay,
  route: CombinedPolicyRoute,
  measurementId?: string,
) {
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
  });
  if (!charge.ok || charge.value.kind !== ChargeOutcomes.CHARGED) {
    return undefined;
  }
  const { runId } = charge.value;
  await tx
    .update(generationAttempt)
    .set({ startedAt: day.at, recordedAt: day.at })
    .where(eq(generationAttempt.runId, runId));
  const [claimed] = await tx
    .update(combinedAttempt)
    .set({
      state: CombinedAttemptStates.DISPATCHING,
      runId,
      dispatchedAt: day.at,
    })
    .where(waiting(scope, request, measurementId))
    .returning({ id: combinedAttempt.id });
  if (!claimed) {
    throw new Error("Combined reservation lost");
  }
  return runId;
}

async function lockAuthorizedRequest(
  tx: Tx,
  request: StoredCombinedRequest,
  measurementId?: string,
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
  const sourceIds = await checkRequest(tx, scope, request);
  if (!isDeepStrictEqual(sourceIds, request.sourceIds)) {
    return undefined;
  }
  const [row] = await tx
    .select({ id: combinedAttempt.id })
    .from(combinedAttempt)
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
export async function claimCombinedMeasurement(
  handle: AppDatabase,
  request: StoredCombinedRequest,
): Promise<string | undefined> {
  const scope = resolveScope(request.ctx);
  return internal(handle).transaction(async (tx) => {
    const policy = await lockAuthorizedRequest(tx, request);
    if (!policy || !(await stillAuthorized(tx, request))) {
      return undefined;
    }
    const [claimed] = await tx
      .update(combinedAttempt)
      .set({ runId: randomUUID() })
      .where(waiting(scope, request))
      .returning({ id: combinedAttempt.runId });
    return claimed?.id ?? undefined;
  });
}

/** Only the caller receiving the committed run id may send one request. */
export async function dispatchCombined(
  handle: AppDatabase,
  request: StoredCombinedRequest,
  measurementId?: string,
): Promise<string | undefined> {
  const { inputs } = request;
  return internal(handle).transaction(async (tx) => {
    const policy = await lockAuthorizedRequest(tx, request, measurementId);
    if (!policy) {
      return undefined;
    }
    // Do not block unrelated generation while waiting for a grant refresh.
    await lockInstanceCap(tx);
    if (!(await stillAuthorized(tx, request))) {
      return undefined;
    }
    const day = await readChargeDay(tx);
    if (day.at >= request.expiresAt) {
      return undefined;
    }
    const quote = quoteCombined(policy, inputs.inputTokens);
    if (
      !quote.ok ||
      quote.value.timeoutMs !== inputs.timeoutMs ||
      quote.value.maxOutputTokens !== inputs.maxOutputTokens
    ) {
      return undefined;
    }
    return reserve(tx, request, day, inputs.route, measurementId);
  });
}
