import { ApiError } from "@web/data/apiFetch";
import { HttpStatuses } from "types/http";
import type { TFunction } from "i18next";
import { CombinedAttemptStates } from "types/combined";
import type { CombinedAttempt } from "../../types";
import { isWaiting } from "../../utils";
import { UnknownValues } from "@web/utils/open-enum/types";
const MS_PER_SECOND = 1_000;
const statusKeys = {
  [CombinedAttemptStates.WAITING]: "combined.status.waiting",
  [CombinedAttemptStates.DISPATCHING]: "combined.status.dispatching",
  [CombinedAttemptStates.VALIDATING]: "combined.status.validating",
  [CombinedAttemptStates.COMPLETED]: "combined.status.completed",
  [CombinedAttemptStates.UNCERTAIN]: "combined.status.uncertain",
  [CombinedAttemptStates.SUPERSEDED]: "combined.status.superseded",
  [CombinedAttemptStates.LIMITED]: "combined.status.limited",
  [UnknownValues.UNKNOWN]: "combined.status.unavailable",
} as const;

export function describeAttempt(
  t: TFunction,
  attempt: CombinedAttempt,
): string {
  if (attempt.state === CombinedAttemptStates.FAILED) {
    switch (attempt.reason) {
      case "validation":
        return t("combined.status.validation");
      case "unavailable":
        return t("combined.status.evidenceUnavailable");
      case "provider":
        return t("combined.status.provider");
      case "timeout":
        return t("combined.status.timeout");
      default:
        return t("combined.status.failed");
    }
  }

  const state = t(statusKeys[attempt.state]);
  if (!isWaiting(attempt) || attempt.elapsedMs === undefined) {
    return state;
  }
  const seconds = Math.floor(attempt.elapsedMs / MS_PER_SECOND);
  return t("combined.status.elapsed", { state, seconds });
}

export function describeRefusal(
  t: TFunction,
  reason: string,
  update: boolean,
): string {
  switch (reason) {
    case "disabled":
      return update
        ? t("combined.reason.updateDisabled")
        : t("combined.reason.disabled");
    case "stale":
      return t("combined.reason.stale");
    case "input-limit":
      return t("combined.reason.input");
    case "output-limit":
      return t("combined.reason.output");
    case "total-limit":
      return t("combined.reason.total");
    case "budget":
      return t("combined.reason.budget");
    case "subscription-unavailable":
      return t("combined.reason.subscription");
    case "price-unknown":
      return t("combined.reason.price");
    default:
      return t("combined.reason.unavailable");
  }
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

export function describeRequestError(t: TFunction, error: unknown): string {
  if (lostAccess(error)) {
    return t("combined.reason.denied");
  }
  if (error instanceof ApiError) {
    switch (error.status) {
      case HttpStatuses.CONFLICT:
        return t("combined.reason.stale");
      case HttpStatuses.BAD_REQUEST:
        return t("combined.reason.invalid");
      case HttpStatuses.TOO_MANY_REQUESTS:
        return t("combined.reason.budget");
    }
  }
  return t("combined.reason.uncertain");
}
