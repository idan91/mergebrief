import {
  EXPECTED_VIEWER_HEADER,
  ProductActionIds,
  type SetReviewPlanBody,
  type ClearReviewPlanBody,
  type ClearReviewPlanResponse,
} from "contract";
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

function resolvePlanFailure(
  error: unknown,
  failure: SessionWriteFailure,
): SessionWriteFailure {
  if (error instanceof ApiError) {
    const denied =
      error.status === HttpStatuses.FORBIDDEN ||
      error.status === HttpStatuses.UNAUTHORIZED ||
      error.status === HttpStatuses.NOT_FOUND;
    if (denied) {
      return { ...failure, copy: "review.plans.unavailable" };
    }
  }
  return failure.copy === "review.writeError.failed"
    ? { ...failure, copy: "review.plans.failed" }
    : failure;
}

export function setReviewPlan(
  scope: PlanScope,
  id: string,
  body: SetReviewPlanBody,
): Promise<SessionWriteResult<PrivatePlan>> {
  const { repoId, prNumber, base, head } = scope;
  return settleSessionWrite(async () => {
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
  }, resolvePlanFailure);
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
    resolvePlanFailure,
  );
}
