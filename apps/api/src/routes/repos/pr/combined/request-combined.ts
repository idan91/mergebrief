import type { CombinedAttemptResponse } from "contract";
import type { CombinedStatus } from "persistence";
import { CombinedAttemptStates } from "types/combined";
import type { Mutable } from "types/utils";

export function shapeAttempt(status: CombinedStatus): CombinedAttemptResponse {
  const { id, state, startedAt } = status;
  const attempt: Mutable<CombinedAttemptResponse> = {
    id: String(id),
    state,
    startedAt: startedAt.toISOString(),
  };
  const running =
    state === CombinedAttemptStates.WAITING ||
    state === CombinedAttemptStates.DISPATCHING ||
    state === CombinedAttemptStates.VALIDATING;
  const end = running ? Date.now() : status.finishedAt?.getTime();
  if (status.reason) {
    attempt.reason = status.reason;
  }
  if (end === undefined) {
    return attempt;
  }
  const elapsedMs = Math.max(0, end - startedAt.getTime());
  return { ...attempt, elapsedMs };
}
