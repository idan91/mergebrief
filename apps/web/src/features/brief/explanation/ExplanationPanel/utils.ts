import { ApiErrorCodes } from "contract";
import type { TFunction } from "i18next";
import { ExplanationAttemptStates } from "types/explanation";
import { HttpStatuses } from "types/http";
import { ApiError } from "@web/data/apiFetch";
import type { ExplanationAttempt } from "../types";
import { isLost, isWaiting, lostAccess } from "../utils";
import {
  RunFailures,
  RunPhases,
  RunStages,
  type Run,
  type RunFailure,
  type RunReading,
} from "./types";

const MS_PER_SECOND = 1_000;
const SECONDS_PER_MINUTE = 60;

export function classifyReason(reason: string | undefined): RunFailure {
  switch (reason) {
    case "validation":
    case "reply-too-long":
    case "no-json":
    case "no-headline":
    case "no-outcomes":
    case "invalid-packet":
    case "no-verified-passage":
    case "unstorable-answer":
      return RunFailures.ANSWER;
    case "stale":
    case "wrong-revision":
      return RunFailures.CHANGED;
    case "timeout":
      return RunFailures.TIMEOUT;
    case "provider":
      return RunFailures.PROVIDER;
    case "budget":
      return RunFailures.LIMIT;
    case "input-limit":
    case "too-large":
      return RunFailures.TOO_LARGE;
    case "no-source-rows":
      return RunFailures.NO_CODE;
    case "subscription-unavailable":
      return RunFailures.SETUP;
    case "custom-address":
      return RunFailures.CUSTOM_ADDRESS;
    case "disabled":
      return RunFailures.DISABLED;
    case "settings-changed":
      return RunFailures.SETTINGS;
    case "denied":
      return RunFailures.DENIED;
    case "unavailable":
    case "invalid-comparison":
      return RunFailures.UNAVAILABLE;
    default:
      return RunFailures.OTHER;
  }
}

/** Any answer but a clear refusal leaves open whether the server took the request. */
export function classifyStartError(error: unknown): RunFailure {
  if (lostAccess(error)) {
    return RunFailures.DENIED;
  }
  if (!(error instanceof ApiError)) {
    return RunFailures.UNCONFIRMED;
  }
  if (error.code === ApiErrorCodes.EXPLANATION_ESTIMATE_EXPIRED) {
    return RunFailures.EXPIRED;
  }
  switch (error.status) {
    case HttpStatuses.CONFLICT:
      return RunFailures.CHANGED;
    case HttpStatuses.BAD_REQUEST:
      return RunFailures.UNAVAILABLE;
    case HttpStatuses.TOO_MANY_REQUESTS:
      return RunFailures.LIMIT;
    default:
      return RunFailures.UNCONFIRMED;
  }
}

function classifyEnded(attempt: ExplanationAttempt): RunFailure {
  switch (attempt.state) {
    case ExplanationAttemptStates.LIMITED:
      return RunFailures.LIMIT;
    case ExplanationAttemptStates.SUPERSEDED:
      return RunFailures.CHANGED;
    default:
      return classifyReason(attempt.reason);
  }
}

function deriveStage(attempt: ExplanationAttempt) {
  switch (attempt.state) {
    case ExplanationAttemptStates.WAITING:
      return RunStages.WAITING;
    case ExplanationAttemptStates.VALIDATING:
      return RunStages.CHECKING;
    case ExplanationAttemptStates.COMPLETED:
      return RunStages.OPENING;
    default:
      return RunStages.WRITING;
  }
}

function buildFailed(failure: RunFailure): Run {
  return { phase: RunPhases.FAILED, failure };
}

export function deriveRun(reading: RunReading): Run {
  const { starting, refusal, startError, attempt, statusError, missing } =
    reading;
  const { openError, outdated, turnedOff, checking } = reading;
  if (starting) {
    return { phase: RunPhases.RUNNING, stage: RunStages.PREPARING };
  }
  const finished = attempt?.state === ExplanationAttemptStates.COMPLETED;
  const following = isWaiting(attempt) || (finished && !missing);
  if (turnedOff && (following || lostAccess(startError))) {
    return buildFailed(RunFailures.DISABLED);
  }
  const unread = !!openError || (!!statusError && !checking);
  const lost = !!attempt && following && (unread || isLost(attempt));
  if (attempt && following && !lost) {
    const stage = deriveStage(attempt);
    return {
      phase: RunPhases.RUNNING,
      stage,
      elapsedMs: attempt.elapsedMs,
    };
  }
  if (refusal !== undefined) {
    return buildFailed(classifyReason(refusal));
  }
  if (startError) {
    return buildFailed(classifyStartError(startError));
  }
  if (lost) {
    const denied = lostAccess(openError) || lostAccess(statusError);
    return buildFailed(denied ? RunFailures.DENIED : RunFailures.LOST);
  }
  if (finished) {
    return outdated
      ? { phase: RunPhases.IDLE }
      : buildFailed(RunFailures.UNAVAILABLE);
  }
  return attempt
    ? buildFailed(classifyEnded(attempt))
    : { phase: RunPhases.IDLE };
}

/** Whether someone's later run took the place of the reader's own. A reused answer is old by nature. */
export function isOvertaken(
  own: ExplanationAttempt | undefined,
  shared: ExplanationAttempt | undefined,
): boolean {
  if (!own || !shared || own.state === ExplanationAttemptStates.COMPLETED) {
    return false;
  }
  return shared.id !== own.id && shared.startedAt > own.startedAt;
}

const FINAL_FAILURES: ReadonlySet<RunFailure> = new Set([
  RunFailures.TOO_LARGE,
  RunFailures.NO_CODE,
  RunFailures.DENIED,
]);

/** Whether asking again can end any other way. */
export function canRetry(failure: RunFailure): boolean {
  return !FINAL_FAILURES.has(failure);
}

export function formatElapsed(
  t: TFunction,
  elapsedMs: number | undefined,
): string | undefined {
  if (elapsedMs === undefined) {
    return undefined;
  }
  const total = Math.floor(elapsedMs / MS_PER_SECOND);
  const minutes = Math.floor(total / SECONDS_PER_MINUTE);
  const seconds = total % SECONDS_PER_MINUTE;
  return minutes
    ? t("explanation.stage.minutes", { minutes, seconds })
    : t("explanation.stage.seconds", { seconds });
}

export function isOnScreen(element: Element | null): boolean {
  if (!element) {
    return false;
  }
  const { top, bottom } = element.getBoundingClientRect();
  return bottom > 0 && top < window.innerHeight;
}
