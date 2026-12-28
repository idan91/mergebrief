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

const NOT_SENT: ExplanationFailure = {
  dispatch: ExplanationDispatches.NOT_SENT,
  reason: ExplanationFailureReasons.TIMEOUT,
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
  function settleInTime<Value>(work: Promise<Value>) {
    return Promise.race([work, aborted(signal, deps).then(() => undefined)]);
  }
  const calls: SplitCalls = {
    id,
    runId,
    inputs,
    request,
    secrets,
    minCallMs,
    settleInTime,
    stop: () => stop.abort(),
    async readAccess() {
      try {
        const access = await settleInTime(deps.checkAccess(id, inputs));
        return access?.ok && !signal.aborted ? access.value : undefined;
      } catch {
        return undefined;
      }
    },
    async ask(packet, until) {
      const leftMs = until - Date.now();
      if (leftMs < minCallMs) {
        return { ok: false, error: NOT_SENT };
      }
      const timeoutMs = Math.min(EXPLANATION_TIMEOUT_MS, leftMs);
      const sent = await send({ ...request, packet, timeoutMs });
      const { usage } = sent.ok ? sent.value : sent.error;
      const isSent =
        sent.ok || sent.error.dispatch !== ExplanationDispatches.NOT_SENT;
      if (isSent) {
        usages.push(usage);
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
  return isOpen && (stopped?.aborted || expired.aborted)
    ? { dispatch: settlement.dispatch, reason }
    : settlement;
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
