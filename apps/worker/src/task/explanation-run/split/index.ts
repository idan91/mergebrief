import { setTimeout as sleep } from "node:timers/promises";
import { aborted } from "node:util";
import { EXPLANATION_TIMEOUT_MS } from "brief-core/explanation-policy";
import {
  ExplanationDispatches,
  ExplanationFailureReasons,
  type ExplanationFailure,
  type ExplanationUsage,
} from "generators/explanation";
import { addUsage } from "../add-usage";
import type {
  ExplanationDeps,
  ExplanationRunFailure,
  ExplanationSettlement,
} from "../types";
import { answerParts } from "./answer-parts";
import { SplitShares } from "./consts";
import { joinParts } from "./join-parts";
import type { SplitCalls, SplitRun } from "./types";

const UNAVAILABLE: ExplanationRunFailure = {
  dispatch: ExplanationDispatches.TERMINAL,
  reason: ExplanationFailureReasons.UNAVAILABLE,
};

const TOO_LATE: ExplanationFailure = {
  dispatch: ExplanationDispatches.NOT_SENT,
  reason: ExplanationFailureReasons.TIMEOUT,
};

/** The access check the caller makes next says why. */
const HELD_BACK: ExplanationFailure = {
  dispatch: ExplanationDispatches.NOT_SENT,
  reason: ExplanationFailureReasons.UNAVAILABLE,
};

interface SplitExplanationTiming {
  readonly totalMs: number;
  /** Aborts when nothing may be waited for any longer. */
  readonly signal: AbortSignal;
}

function openCalls(
  { id, runId, inputs, request, secrets, send }: SplitRun,
  { totalMs, signal }: SplitExplanationTiming,
  stop: AbortController,
  deps: ExplanationDeps,
) {
  const usages: (ExplanationUsage | undefined)[] = [];
  const minCallMs = Math.floor(totalMs * SplitShares.MIN_CALL);
  const maxCheckMs = Math.floor(totalMs * SplitShares.CHECK);
  const checks = new Set<Promise<unknown>>();
  let isAccessLost = false;
  function hasTime(until: number) {
    const leftMs = until - Date.now();
    const hasRoom = leftMs >= minCallMs;
    return hasRoom && !signal.aborted;
  }
  async function settleInTime<Value>(work: Promise<Value>, until?: number) {
    const settled = new AbortController();
    const waits = [aborted(signal, deps).then(() => undefined)];
    if (until !== undefined) {
      const leftMs = Math.max(until - Date.now(), 0);
      const late = sleep(leftMs, undefined, { signal: settled.signal });
      waits.push(late.catch(() => undefined));
    }
    try {
      return await Promise.race([work, ...waits]);
    } finally {
      settled.abort();
    }
  }
  async function checkOnce() {
    try {
      const until = Date.now() + maxCheckMs;
      const access = await settleInTime(deps.checkAccess(id, inputs), until);
      const isReadable = access?.ok && !signal.aborted;
      return isReadable ? access.value : undefined;
    } catch {
      return undefined;
    }
  }
  /** One failed or slow answer from GitHub must not end an explanation that is mostly paid for. */
  async function checkAccess() {
    const access = await checkOnce();
    return access || signal.aborted ? access : checkOnce();
  }
  /** Waits for every access check under way, since one of them may end the run. */
  async function waitForAccess() {
    while (checks.size) {
      // oxlint-disable-next-line no-await-in-loop -- a check can start while others are waited for
      await Promise.all(checks);
    }
    return !isAccessLost;
  }
  async function sendInTime(packet: string, until: number) {
    if (!(await waitForAccess())) {
      return { ok: false, error: HELD_BACK } as const;
    }
    const leftMs = until - Date.now();
    if (leftMs < minCallMs) {
      return { ok: false, error: TOO_LATE } as const;
    }
    const timeoutMs = Math.min(EXPLANATION_TIMEOUT_MS, leftMs);
    return send({ ...request, packet, timeoutMs });
  }
  function releaseRetry() {
    void deps.releaseRetry(id, runId).catch(() => undefined);
  }
  const calls: SplitCalls = {
    id,
    runId,
    inputs,
    request,
    secrets,
    minCallMs,
    hasTime,
    settleInTime,
    waitForAccess,
    releaseRetry,
    stop: () => stop.abort(),
    async readAccess() {
      const check = checkAccess();
      checks.add(check);
      const access = await check;
      isAccessLost ||= !access;
      checks.delete(check);
      return access;
    },
    async ask(packet, until, isRetry) {
      const sent = await sendInTime(packet, until);
      const { usage } = sent.ok ? sent.value : sent.error;
      const isSent =
        sent.ok || sent.error.dispatch !== ExplanationDispatches.NOT_SENT;
      if (isSent) {
        usages.push(usage);
      } else if (isRetry) {
        releaseRetry();
      }
      return sent;
    },
  };
  function sumUsage(): ExplanationUsage | undefined {
    const [first, ...others] = usages;
    return others.reduce(addUsage, first);
  }
  return { calls, sumUsage };
}

async function runCalls(
  run: SplitRun,
  calls: SplitCalls,
  totalMs: number,
  deps: ExplanationDeps,
): Promise<ExplanationSettlement> {
  const { id, runId, packets, unread, deadline } = run;
  const partsUntil = deadline - Math.floor(totalMs * SplitShares.JOIN);
  const parts = await answerParts(packets, partsUntil, calls, deps);
  if (!parts.ok) {
    return parts.error;
  }
  const { missing } = parts.value;
  const found = { ...run, ...parts.value, missing: [...missing, ...unread] };
  if (!(await calls.readAccess())) {
    return UNAVAILABLE;
  }
  const joinUntil = deadline - Math.floor(totalMs * SplitShares.FINISH);
  const joined = await joinParts(found, joinUntil, calls, deps);
  if (!joined.ok) {
    return joined.error.outcome;
  }

  if (!(await calls.settleInTime(deps.validating(id, runId)))) {
    return UNAVAILABLE;
  }
  const access = await calls.readAccess();
  if (!access) {
    return UNAVAILABLE;
  }
  return {
    dispatch: ExplanationDispatches.TERMINAL,
    answer: joined.value,
    historical: !access.current,
    failedParts: missing.length,
  };
}

/** An access check cut short looks like lost access, so the clock and the stop have the last word. */
function nameEnding(
  settlement: ExplanationSettlement,
  stopped: AbortSignal | undefined,
  expired: AbortSignal,
): ExplanationSettlement {
  const isOpen =
    "answer" in settlement ||
    settlement.reason === ExplanationFailureReasons.UNAVAILABLE;
  const { CANCELLED, TIMEOUT } = ExplanationFailureReasons;
  const reason = stopped?.aborted ? CANCELLED : TIMEOUT;
  const isCut = stopped?.aborted || expired.aborted;
  const isRenamed = isOpen && isCut;
  return isRenamed ? { dispatch: settlement.dispatch, reason } : settlement;
}

/** Explains a pull request too large for one call: each part in its own call, then one that joins them. */
export async function runSplitAttempt(
  run: SplitRun,
  deps: ExplanationDeps,
): Promise<ExplanationSettlement> {
  const totalMs = run.deadline - Date.now();
  const expired = AbortSignal.timeout(Math.max(totalMs, 0));
  const stop = new AbortController();
  const signals = deps.signal ? [deps.signal, stop.signal] : [stop.signal];
  const signal = AbortSignal.any(signals);
  const bound = { ...deps, signal };
  const { calls, sumUsage } = openCalls(
    { ...run, request: { ...run.request, signal } },
    { totalMs, signal: AbortSignal.any([signal, expired]) },
    stop,
    bound,
  );
  let settlement: ExplanationSettlement = UNAVAILABLE;
  try {
    settlement = await runCalls(run, calls, totalMs, bound);
  } catch {
    // The calls made so far still count.
  } finally {
    stop.abort();
  }
  const ending = nameEnding(settlement, deps.signal, expired);
  const usage = sumUsage();
  return usage ? { ...ending, usage } : ending;
}
