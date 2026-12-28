import { EXPLANATION_TIMEOUT_MS } from "brief-core/explanation-policy";
import {
  ExplanationDispatches,
  ExplanationFailureReasons,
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

function openCalls(
  { id, runId, inputs, request, secrets, send }: SplitRun,
  totalMs: number,
  stop: AbortController,
) {
  const usages: (ExplanationUsage | undefined)[] = [];
  const calls: SplitCalls = {
    id,
    runId,
    inputs,
    request,
    secrets,
    minCallMs: Math.floor(totalMs * SplitShares.MIN_CALL),
    stop: () => stop.abort(),
    async ask(packet, until) {
      const leftMs = Math.max(until - Date.now(), 1);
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
  partsUntil: number,
  deps: ExplanationDeps,
): Promise<ExplanationSettlement> {
  const { id, runId, inputs, packets, unread, deadline } = run;
  const parts = await answerParts(packets, partsUntil, calls, deps);
  if (!parts.ok) {
    return parts.error;
  }
  const { answers, missing } = parts.value;
  const found = { ...run, answers, missing: [...missing, ...unread] };
  const joined = await joinParts(found, deadline, calls, deps);
  if (!joined.ok) {
    return joined.error.outcome;
  }

  if (!(await deps.validating(id, runId))) {
    return UNAVAILABLE;
  }
  const access = await deps.checkAccess(id, inputs);
  if (!access.ok) {
    return UNAVAILABLE;
  }
  return {
    dispatch: ExplanationDispatches.TERMINAL,
    answer: joined.value,
    historical: !access.value.current,
    failedParts: missing.length,
  };
}

/** Explains a pull request too large for one call: each part in its own call, then one that joins them. */
export async function runSplitAttempt(
  run: SplitRun,
  deps: ExplanationDeps,
): Promise<ExplanationSettlement> {
  const stop = new AbortController();
  const signals = deps.signal ? [deps.signal, stop.signal] : [stop.signal];
  const signal = AbortSignal.any(signals);
  const request = { ...run.request, signal };
  const totalMs = run.deadline - Date.now();
  const partsUntil = run.deadline - Math.floor(totalMs * SplitShares.JOIN);
  const { calls, sumUsage } = openCalls({ ...run, request }, totalMs, stop);
  let settlement: ExplanationSettlement = UNAVAILABLE;
  try {
    const bound = { ...deps, signal };
    settlement = await runCalls(run, calls, partsUntil, bound);
  } catch {
    // The calls made so far still count.
  }
  const usage = sumUsage();
  return usage ? { ...settlement, usage } : settlement;
}
