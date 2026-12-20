import { CombinedAttemptStates } from "types/combined";
import type { CombinedAttempt } from "./types";

export function isWaiting(attempt: CombinedAttempt | undefined): boolean {
  const state = attempt?.state;
  const active =
    state === CombinedAttemptStates.WAITING ||
    state === CombinedAttemptStates.DISPATCHING ||
    state === CombinedAttemptStates.VALIDATING;
  return active;
}

const MAX_WAIT_MS = 120_000;
export function isPaused(attempt: CombinedAttempt | undefined): boolean {
  const overdue = (attempt?.elapsedMs ?? 0) >= MAX_WAIT_MS;
  const paused = isWaiting(attempt) && overdue;
  return paused;
}
