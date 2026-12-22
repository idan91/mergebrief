import { CombinedAttemptStates } from "types/combined";
import { HttpStatuses } from "types/http";
import { ApiError } from "@web/data/apiFetch";
import type { CombinedAttempt } from "./types";

export function isWaiting(attempt: CombinedAttempt | undefined): boolean {
  const state = attempt?.state;
  const active =
    state === CombinedAttemptStates.WAITING ||
    state === CombinedAttemptStates.DISPATCHING ||
    state === CombinedAttemptStates.VALIDATING;
  return active;
}

const QUICK_POLL_MS = 2_000;
const SLOW_POLL_MS = 5_000;
const SLOW_AFTER_MS = 120_000;
/** Longer than the hour a run may wait plus the 15 minutes it may take. */
const LOST_AFTER_MS = 4_800_000;

/** `false` once a run is so old that its worker must be gone. */
export function derivePollInterval(
  attempt: CombinedAttempt | undefined,
): number | false {
  if (isLost(attempt)) {
    return false;
  }
  const slow = (attempt?.elapsedMs ?? 0) >= SLOW_AFTER_MS;
  return slow ? SLOW_POLL_MS : QUICK_POLL_MS;
}

export function isLost(attempt: CombinedAttempt | undefined): boolean {
  const overdue = (attempt?.elapsedMs ?? 0) >= LOST_AFTER_MS;
  return isWaiting(attempt) && overdue;
}

export function lostAccess(error: unknown): boolean {
  if (!(error instanceof ApiError)) {
    return false;
  }
  const denied =
    error.status === HttpStatuses.NOT_FOUND ||
    error.status === HttpStatuses.UNAUTHORIZED ||
    error.status === HttpStatuses.FORBIDDEN;
  return denied;
}
