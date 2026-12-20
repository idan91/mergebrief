import type {
  ReviewPlanDecision,
  ReviewPlanPlacement,
  ReviewPlanTarget,
} from "types/reviews";

import type { QuestionChain } from "./continuity";
import type { ReviewSessionId } from "../../types";
import type { ReviewSessionKey } from "../review-session";

export interface ReviewPlanCarry {
  readonly chain: QuestionChain;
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
  readonly target?: never;
  readonly expectedVersion?: never;
}

interface SelectedReviewPlan {
  readonly id: string;
  readonly target: ReviewPlanTarget;
  readonly original?: never;
  readonly expectedVersion?: never;
}

interface ExistingReviewPlan extends ClearReviewPlanInput {
  readonly target?: never;
  readonly original?: never;
}

export type SetReviewPlanInput = ReviewPlanDecision & {
  readonly authorizedResultId?: string;
} & (NewReviewPlan | SelectedReviewPlan | ExistingReviewPlan);
