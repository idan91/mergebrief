import { ExplanationViewStates } from "contract";
import { ExplanationAttemptStates } from "types/explanation";
import { HttpStatuses } from "types/http";
import { ApiError } from "@web/data/apiFetch";
import { UnknownValues } from "@web/utils/open-enum/types";
import {
  ExplanationStates,
  type ExplanationAttempt,
  type ExplanationView,
  type ExplanationState,
} from "./types";

export function isWaiting(attempt: ExplanationAttempt | undefined): boolean {
  const state = attempt?.state;
  const active =
    state === ExplanationAttemptStates.WAITING ||
    state === ExplanationAttemptStates.DISPATCHING ||
    state === ExplanationAttemptStates.VALIDATING;
  return active;
}

const QUICK_POLL_MS = 2_000;
const SLOW_POLL_MS = 5_000;
const SLOW_AFTER_MS = 120_000;
/** Longer than the hour a run may wait plus the 15 minutes it may take. */
const LOST_AFTER_MS = 4_800_000;

/** `false` once a run is so old that its worker must be gone. */
export function derivePollInterval(
  attempt: ExplanationAttempt | undefined,
): number | false {
  if (isLost(attempt)) {
    return false;
  }
  const slow = (attempt?.elapsedMs ?? 0) >= SLOW_AFTER_MS;
  return slow ? SLOW_POLL_MS : QUICK_POLL_MS;
}

/** How soon to look again for an automatic run; an outage slows the wait, a refusal ends it. */
export function deriveAutomaticPollInterval(
  view: ExplanationView | undefined,
  error: unknown,
): number | false {
  if (!view?.awaitsAutomatic || lostAccess(error)) {
    return false;
  }
  const interval = derivePollInterval(view.attempt);
  return error && interval ? SLOW_POLL_MS : interval;
}

export function isLost(attempt: ExplanationAttempt | undefined): boolean {
  const overdue = (attempt?.elapsedMs ?? 0) >= LOST_AFTER_MS;
  return isWaiting(attempt) && overdue;
}

export function isTurnedOff(view: ExplanationView | undefined): boolean {
  return (
    !view?.enabled ||
    view.state === ExplanationViewStates.DISABLED ||
    view.state === UnknownValues.UNKNOWN
  );
}

export function deriveExplanation(view: ExplanationView): ExplanationState {
  if (isTurnedOff(view)) {
    return ExplanationStates.OFF;
  }
  if (view.result) {
    return ExplanationStates.CURRENT;
  }
  return view.state === ExplanationViewStates.HISTORICAL
    ? ExplanationStates.OUTDATED
    : ExplanationStates.NONE;
}

/** Whether an explanation leads the page, a current or an older one. */
export function isExplained(state: ExplanationState): boolean {
  return (
    state === ExplanationStates.CURRENT || state === ExplanationStates.OUTDATED
  );
}

/** Whether a new explanation may still land on the open page. */
export function mayArrive(state: ExplanationState): boolean {
  return (
    state === ExplanationStates.NONE || state === ExplanationStates.OUTDATED
  );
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
