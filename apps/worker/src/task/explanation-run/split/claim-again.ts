import type { ExplanationDeps, ExplanationRetryCause } from "../types";
import { RetryClaims, type RetryClaim, type SplitCalls } from "./types";

/** Gives back a run whose count came in after the explanation had ended. */
async function releaseLate(
  claim: Promise<boolean>,
  { releaseRetry }: SplitCalls,
) {
  const claimed = await claim.catch(() => false);
  if (claimed) {
    await releaseRetry();
  }
}

/** Whether a call may be made once more, counted as one more run first. */
export async function claimAgain(
  cause: ExplanationRetryCause,
  until: number,
  calls: SplitCalls,
  deps: ExplanationDeps,
): Promise<RetryClaim> {
  const { id, runId, hasTime, readAccess, settleInTime } = calls;
  const access = await readAccess();
  // The call would wait for the other checks too, when its run is already counted.
  const isLost = !access || !(await calls.waitForAccess());
  if (isLost) {
    return RetryClaims.DENIED;
  }
  const isWanted = () => hasTime(until);
  // Measured after the access checks, which can wait on GitHub.
  const isOutdated = !access.current || !isWanted();
  if (isOutdated) {
    return RetryClaims.SKIPPED;
  }
  try {
    const claim = deps.claimRetry(id, runId, { cause, isWanted });
    const claimed = await settleInTime(claim);
    if (claimed === undefined) {
      void releaseLate(claim, calls);
    }
    return claimed ? RetryClaims.CLAIMED : RetryClaims.SKIPPED;
  } catch {
    return RetryClaims.SKIPPED;
  }
}
