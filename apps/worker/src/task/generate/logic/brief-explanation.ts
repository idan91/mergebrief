import { once } from "node:events";
import { setTimeout as sleep } from "node:timers/promises";
import type { BriefRowId } from "persistence";
import { GenerationPhases } from "types/generations";
import type {
  BriefExplanationLimit,
  StoredBriefTarget,
} from "../../explanation-automatic/types";
import { EXPLANATION_TIMES } from "../consts";
import type { BriefRef, FreshRun, RunContext } from "../types";
import { bindRunStops } from "./step-span";
import { throwOnClaimLost } from "./supersession-watch";

/** The explanation of a brief that is open to readers, maybe still being written. */
export interface RunningExplanation {
  /** Never rejects. */
  readonly settled: Promise<void>;
}

function buildTarget(
  context: RunContext,
  briefId: BriefRowId,
): StoredBriefTarget {
  const { payload, prInfo, prRow, repoSlug } = context;
  const { ctx, pullRequestId, headSha } = payload;
  const { repoId, prNumber } = prRow;
  const { baseSha } = prInfo;
  return {
    ctx,
    pullRequestId,
    briefId,
    repoId,
    repoSlug,
    prNumber,
    baseSha,
    headSha,
  };
}

/** How long to hide the brief about to be stored; undefined when no explanation comes with it. */
export async function decideExplanationWait(
  context: RunContext,
): Promise<number | undefined> {
  const { deps, payload, prRow, run, log } = context;
  const { ctx } = payload;
  const { repoId } = prRow;
  const owed = await deps.explainer?.isOwed({ ctx, repoId }, log);
  if (owed !== true) {
    return undefined;
  }
  run.explanationTimes = deps.explanationTimes ?? EXPLANATION_TIMES;
  return run.explanationTimes.waitMs;
}

/**
 * Writes the explanation of the brief just stored, then opens the brief to
 * readers: once the explanation settled, however it ended, once the wait is
 * over, or once the run is stopped. Undefined when none comes with the brief.
 */
export async function openExplainedBrief(
  context: RunContext,
  { runId }: FreshRun,
  brief: BriefRef,
): Promise<RunningExplanation | undefined> {
  const { deps, payload, projection, target, run, store, log } = context;
  const { explainer } = deps;
  const times = run.explanationTimes;
  if (explainer === undefined || times === undefined) {
    return undefined;
  }

  const stop = bindRunStops(context);
  const phase = GenerationPhases.EXPLAINING;
  throwOnClaimLost(await projection.advanceRun(target, runId, phase));
  const limit = openLimit(stop, times.limitMs);
  const wait = AbortSignal.any([stop, AbortSignal.timeout(times.waitMs)]);
  run.explanationPhase = "running";
  const written = explainer
    .write(buildTarget(context, brief.id), log, limit, (status) => {
      run.explanationPhase = status;
    })
    .finally(() => {
      if (run.explanationPhase === "running") {
        run.explanationPhase = "settled";
      }
    });
  const settled = settleWithin(written, limit.signal, times.stopGraceMs);
  try {
    await waitUntilAborted(settled, wait);
    await store.briefs.open(payload.pullRequestId, brief.id);
  } catch (error) {
    await settled;
    throw error;
  }
  return { settled };
}

/** Counted from now. The later deadline of the two an extension could give holds. */
function openLimit(stop: AbortSignal, limitMs: number): BriefExplanationLimit {
  const expired = new AbortController();
  const startedAt = Date.now();
  let deadline = startedAt;
  let timer: NodeJS.Timeout | undefined;
  function extendTo(longerMs: number) {
    clearTimeout(timer);
    deadline = Math.max(deadline, startedAt + longerMs);
    timer = setTimeout(() => expired.abort(), deadline - Date.now());
    timer.unref();
    return deadline;
  }
  extendTo(limitMs);
  return { signal: AbortSignal.any([stop, expired.signal]), extendTo };
}

/** A read that ignores its signal, such as one waiting out a GitHub rate limit, cannot hold the run. */
async function settleWithin(
  written: Promise<void>,
  limit: AbortSignal,
  graceMs: number,
): Promise<void> {
  await waitUntilAborted(written, limit);
  if (limit.aborted) {
    const grace = sleep(graceMs, undefined, { ref: false });
    await Promise.race([written, grace]);
  }
}

async function waitUntilAborted(
  work: Promise<void>,
  signal: AbortSignal,
): Promise<void> {
  if (!signal.aborted) {
    await Promise.race([work, once(signal, "abort")]);
  }
}

/** Leaves a stored brief's explanation to its own job, unless this run wrote it. */
export async function queueOwedExplanation(
  context: RunContext,
  briefId: BriefRowId | undefined,
): Promise<void> {
  const { deps, run, log } = context;
  if (briefId === undefined || run.explanationTimes !== undefined) {
    return;
  }
  await deps.explainer?.queue(buildTarget(context, briefId), log);
}
