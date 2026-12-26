import type {
  CombinedAttemptResult,
  CombinedDispatch,
  CombinedFailureReason,
  CombinedUsage,
} from "./types";

export function failAttempt(
  reason: CombinedFailureReason,
  dispatch: CombinedDispatch,
  usage?: CombinedUsage,
): CombinedAttemptResult {
  const error = usage ? { reason, dispatch, usage } : { reason, dispatch };
  return { ok: false, error };
}
