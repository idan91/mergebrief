import {
  ExplanationSteps,
  type ExplanationDeps,
  type ExplanationRetryCause,
} from "../types";
import {
  ExplanationRetryClaims,
  type ExplanationRetryClaim,
  type ExplanationSplitCalls,
} from "./types";

/** Gives back a run whose count came in too late for its call. */
async function releaseLate(
  claim: Promise<boolean>,
  { id, releaseRetry }: ExplanationSplitCalls,
  deps: ExplanationDeps,
) {
  try {
    if (await claim) {
      releaseRetry();
    }
  } catch (error) {
    deps.reportError(id, ExplanationSteps.RETRY, error);
  }
}

/** Whether a call may be made once more, counted as one more run first. */
export async function claimAgain(
  cause: ExplanationRetryCause,
  until: number,
  calls: ExplanationSplitCalls,
  deps: ExplanationDeps,
): Promise<ExplanationRetryClaim> {
  const { id, runId, hasTime, readAccess, settleInTime } = calls;
  const access = await readAccess();
  // The call would wait for the other checks too, when its run is already counted.
  const isLost = !access || !(await calls.waitForAccess());
  if (isLost) {
    return ExplanationRetryClaims.DENIED;
  }
  const isWanted = () => hasTime(until);
  // Measured after the access checks, which can wait on GitHub.
  const isOutdated = !access.current || !isWanted();
  if (isOutdated) {
    return ExplanationRetryClaims.SKIPPED;
  }
  try {
    const claim = deps.claimRetry(id, runId, { cause, isWanted });
    const claimed = await settleInTime(claim, until);
    if (claimed === undefined) {
      void releaseLate(claim, calls, deps);
    }
    return claimed
      ? ExplanationRetryClaims.CLAIMED
      : ExplanationRetryClaims.SKIPPED;
  } catch (error) {
    deps.reportError(id, ExplanationSteps.RETRY, error);
    return ExplanationRetryClaims.SKIPPED;
  }
}
