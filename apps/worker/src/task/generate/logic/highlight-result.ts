import { hash } from "node:crypto";
import type { HighlightResult } from "brief-core/highlights";
import { createExplanationHistory, ObservationKinds } from "persistence";
import type { BriefRef, RunContext } from "../types";

/** Never wait for an answer or ask for one on behalf of a comparison. */
export async function readHighlightResult(
  context: RunContext,
  brief: BriefRef,
): Promise<HighlightResult | undefined> {
  const { deps, payload, prInfo, prRow, run, store, log } = context;
  if (
    !deps.revisionHighlights ||
    context.watch.getCheckedBase?.() !== prInfo.baseSha ||
    context.watch.signal.aborted ||
    context.watch.getObserved() ||
    (run.explanationPhase !== "settled" && run.explanationPhase !== "reused")
  ) {
    return undefined;
  }
  const { ctx, pullRequestId, headSha } = payload;
  try {
    const owed = await deps.explainer?.isOwed(
      { ctx, repoId: prRow.repoId },
      log,
    );
    if (!owed) {
      return undefined;
    }
    const history = createExplanationHistory(deps.handle, ctx);
    const target = { pullRequestId, briefId: brief.id };
    const [result] = await history.results(
      target,
      async (source) => source.kind === ObservationKinds.REQUEST,
    );
    if (
      !result ||
      result.baseSha !== prInfo.baseSha ||
      result.headSha !== headSha ||
      result.headIndex !== brief.headIndex
    ) {
      return undefined;
    }
    const row = await store.briefs.get(pullRequestId, prInfo.baseSha, headSha);
    if (
      !row ||
      row.id !== brief.id ||
      hash("sha256", row.body) !== result.briefDigest
    ) {
      return undefined;
    }
    if (context.watch.signal.aborted || context.watch.getObserved()) {
      return undefined;
    }
    return { ...result, current: true };
  } catch {
    log.warn("generate: explanation unavailable for revision highlighting");
    return undefined;
  }
}
