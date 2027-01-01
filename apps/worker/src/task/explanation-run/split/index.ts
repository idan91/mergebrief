import { EXPLANATION_TIMEOUT_MS } from "brief-core/explanation-policy";
import {
  ExplanationDispatches,
  ExplanationFailureReasons,
  type ExplanationFailure,
  type ExplanationUsage,
} from "generators/explanation";
import { addUsage } from "../add-usage";
import {
  ExplanationSteps,
  type ExplanationDeps,
  type ExplanationRunFailure,
  type ExplanationSettlement,
} from "../types";
import { answerParts } from "./answer-parts";
import { SplitShares } from "./consts";
import { joinParts } from "./join-parts";
import { openAccessChecks } from "./open-access-checks";
import { settleInTime } from "./settle-in-time";
import type { ExplanationSplitCalls, ExplanationSplitRun } from "./types";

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
  { id, runId, inputs, request, secrets, send }: ExplanationSplitRun,
  { totalMs, signal }: SplitExplanationTiming,
  stop: AbortController,
  deps: ExplanationDeps,
) {
  const usages: (ExplanationUsage | undefined)[] = [];
  const minCallMs = Math.floor(totalMs * SplitShares.MIN_CALL);
  function hasTime(until: number) {
    const leftMs = until - Date.now();
    const isOpen = leftMs >= minCallMs && !signal.aborted;
    return isOpen;
  }
  const settle: ExplanationSplitCalls["settleInTime"] = (work, until) =>
    settleInTime(work, { signal, until });
  const maxCheckMs = Math.floor(totalMs * SplitShares.CHECK);

  const { readAccess, waitForAccess } = openAccessChecks(
    { id, inputs },
    { signal, maxCheckMs, settleInTime: settle },
    deps,
  );

  async function checkBeforeSending() {
    const ready = await waitForAccess();
    const access = ready && (await readAccess());
    const allowed = access && (await waitForAccess());
    return allowed ? access : undefined;
  }

  async function sendInTime(packet: string, until: number, isRetry: boolean) {
    const access = await checkBeforeSending();
    if (!access) {
      return { ok: false, error: HELD_BACK } as const;
    }

    const leftMs = until - Date.now();
    const superseded = isRetry && !access.current;
    if (superseded || leftMs < minCallMs) {
      return { ok: false, error: TOO_LATE } as const;
    }
    const timeoutMs = Math.min(EXPLANATION_TIMEOUT_MS, leftMs);
    async function canResend() {
      const fresh = await checkBeforeSending();
      const allowed = fresh && (!isRetry || fresh.current);
      const canSend = Boolean(allowed) && hasTime(until);
      return canSend;
    }
    const window = { endsAt: until, minMs: minCallMs };
    return send({ ...request, packet, timeoutMs, window }, canResend);
  }

  function releaseRetry() {
    void deps.releaseRetry(id, runId).catch((error: unknown) => {
      deps.reportError(id, ExplanationSteps.RELEASE, error);
    });
  }
  const calls: ExplanationSplitCalls = {
    id,
    runId,
    inputs,
    request,
    secrets,
    minCallMs,
    hasTime,
    settleInTime: settle,
    readAccess,
    waitForAccess,
    releaseRetry,
    stop: () => stop.abort(),
    async ask(packet, until, isRetry) {
      const sent = await sendInTime(packet, until, isRetry);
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
  run: ExplanationSplitRun,
  calls: ExplanationSplitCalls,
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
  // The join subtracts verified groups from the plan. Only failed parts lose files.
  const groups = packets.flatMap(({ covers }) => covers.groups);
  const found = {
    ...run,
    ...parts.value,
    missing: [{ groups, files: [] }, ...missing, ...unread],
  };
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
  run: ExplanationSplitRun,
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
  } catch (error) {
    // The calls made so far still count.
    deps.reportError(run.id, ExplanationSteps.ANSWER, error);
  } finally {
    stop.abort();
  }
  const ending = nameEnding(settlement, deps.signal, expired);
  const usage = sumUsage();
  return usage ? { ...ending, usage } : ending;
}
