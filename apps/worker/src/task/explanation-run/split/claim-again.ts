import type { ExplanationDeps, ExplanationRetryCause } from "../types";
import type { SplitCalls } from "./types";

/** Whether a call may be made once more, counted as one more run first. */
export async function claimAgain(
  cause: ExplanationRetryCause,
  until: number,
  { id, runId, inputs, minCallMs }: SplitCalls,
  deps: ExplanationDeps,
): Promise<boolean> {
  try {
    const access = await deps.checkAccess(id, inputs);
    const wanted = access.ok && access.value.current && !deps.signal?.aborted;
    // Measured after the access check, which can wait on GitHub.
    const isInTime = until - Date.now() >= minCallMs;
    return wanted && isInTime && (await deps.claimRetry(id, runId, cause));
  } catch {
    return false;
  }
}
