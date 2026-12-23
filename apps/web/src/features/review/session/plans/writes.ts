import {
  EXPECTED_VIEWER_HEADER,
  ProductActionIds,
  type SetReviewPlanBody,
  type ClearReviewPlanBody,
  type ClearReviewPlanResponse,
} from "contract";
import type { TranslationKey } from "i18n";
import { HttpStatuses } from "types/http";
import { ApiError } from "@web/data/apiFetch";
import { request } from "@web/data/request";
import {
  settleSessionWrite,
  type SessionWriteFailure,
  type SessionWriteResult,
} from "../writes";
import { setPlanSchema, clearPlanSchema } from "./schemas";
import type { PlanScope, PrivatePlan } from "./types";

/** The server no longer shows this reviewer their saved items. */
export function isPlanAccessDenied(error: unknown): boolean {
  return (
    error instanceof ApiError &&
    (error.status === HttpStatuses.FORBIDDEN ||
      error.status === HttpStatuses.UNAUTHORIZED ||
      error.status === HttpStatuses.NOT_FOUND)
  );
}

function resolvePlanFailure(
  error: unknown,
  failure: SessionWriteFailure,
  failedCopy: TranslationKey,
): SessionWriteFailure {
  if (isPlanAccessDenied(error)) {
    return { ...failure, copy: "review.saved.unavailable" };
  }
  return failure.copy === "review.writeError.failed"
    ? { ...failure, copy: failedCopy }
    : failure;
}

export function setReviewPlan(
  scope: PlanScope,
  id: string,
  body: SetReviewPlanBody,
): Promise<SessionWriteResult<PrivatePlan>> {
  const { repoId, prNumber, base, head } = scope;
  const failedCopy =
    body.target === undefined
      ? "review.saved.noteFailed"
      : "review.saved.saveFailed";
  return settleSessionWrite(
    async () => {
      const response = await request(
        ProductActionIds.SET_REVIEW_PLAN,
        {
          params: { repoId, prNumber, id },
          query: { base, head },
          headers: { [EXPECTED_VIEWER_HEADER]: scope.viewerId },
          body,
        },
        setPlanSchema.refine(({ plan }) => plan.id === id),
      );
      return response.plan;
    },
    (error, failure) => resolvePlanFailure(error, failure, failedCopy),
  );
}

export function clearReviewPlan(
  scope: PlanScope,
  id: string,
  body: ClearReviewPlanBody,
): Promise<SessionWriteResult<ClearReviewPlanResponse>> {
  const { repoId, prNumber, base, head } = scope;
  return settleSessionWrite(
    () =>
      request(
        ProductActionIds.CLEAR_REVIEW_PLAN,
        {
          params: { repoId, prNumber, id },
          query: { base, head },
          headers: { [EXPECTED_VIEWER_HEADER]: scope.viewerId },
          body,
        },
        clearPlanSchema,
      ),
    (error, failure) =>
      resolvePlanFailure(error, failure, "review.saved.removeFailed"),
  );
}
