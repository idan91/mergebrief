import type { ValueOf } from "types/utils";
import type { ExplanationDeps, ExplanationRetryCause } from "../types";
import type { SplitCalls } from "./types";

export const RetryClaims = {
  CLAIMED: "claimed",
  /** No time or no run is left for it, or the pull request moved on. */
  SKIPPED: "skipped",
  /** The repository may no longer be read, so no call at all may go out. */
  DENIED: "denied",
} as const;
type RetryClaim = ValueOf<typeof RetryClaims>;

/** Whether a call may be made once more, counted as one more run first. */
export async function claimAgain(
  cause: ExplanationRetryCause,
  until: number,
  { id, runId, hasTime, readAccess, settleInTime }: SplitCalls,
  deps: ExplanationDeps,
): Promise<RetryClaim> {
  const access = await readAccess();
  if (!access) {
    return RetryClaims.DENIED;
  }
  const isWanted = () => hasTime(until);
  // Measured after the access check, which can wait on GitHub.
  if (!access.current || !isWanted()) {
    return RetryClaims.SKIPPED;
  }
  try {
    const claim = deps.claimRetry(id, runId, { cause, isWanted });
    const claimed = await settleInTime(claim);
    return claimed ? RetryClaims.CLAIMED : RetryClaims.SKIPPED;
  } catch {
    return RetryClaims.SKIPPED;
  }
}
