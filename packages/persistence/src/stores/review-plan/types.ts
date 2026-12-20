import type { ReviewPlanDecision, ReviewPlanPlacement } from "types/reviews";

import type { ReviewSessionId } from "../../types";
import type { ReviewSessionKey } from "../review-session";

export interface ReviewPlanCarry {
  readonly key: ReviewSessionKey;
  readonly destination: ReviewSessionId | undefined;
}

export const ReviewPlanErrorCodes = {
  PLAN_CONFLICT: "plan-conflict",
  PLAN_INCOMPATIBLE: "plan-incompatible",
} as const;

export interface ClearReviewPlanInput {
  readonly id: string;
  readonly expectedVersion: number;
}

interface NewReviewPlan {
  readonly id: string;
  readonly original: ReviewPlanPlacement;
  readonly expectedVersion?: never;
}

interface ExistingReviewPlan extends ClearReviewPlanInput {
  readonly original?: never;
}

export type SetReviewPlanInput = ReviewPlanDecision &
  (NewReviewPlan | ExistingReviewPlan);
