import type { BriefRowId } from "persistence";
import type { RunContext } from "../types";

/** The Brief's row is settled by now, so nothing here can change how the run ended. */
export async function explainFinishedBrief(
  context: RunContext,
  briefId: BriefRowId | undefined,
): Promise<void> {
  const { deps, payload, prInfo, prRow, repoSlug, log } = context;
  if (deps.explainBrief === undefined || briefId === undefined) {
    return;
  }
  const { ctx, pullRequestId, headSha } = payload;
  const { repoId, prNumber } = prRow;
  const { baseSha } = prInfo;
  await deps.explainBrief(
    {
      ctx,
      pullRequestId,
      briefId,
      repoId,
      repoSlug,
      prNumber,
      baseSha,
      headSha,
    },
    log,
  );
}
