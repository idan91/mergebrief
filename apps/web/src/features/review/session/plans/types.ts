import type {
  ReviewPlan,
  ReviewPlanPlacement,
  ReviewPlanTarget,
} from "types/reviews";
import type { UnknownValue } from "@web/utils/open-enum/types";
import type { SessionWriteTarget } from "../writes";

interface PlanPlacement extends Omit<ReviewPlanPlacement, "target"> {
  readonly target: Omit<ReviewPlanTarget, "kind"> & {
    readonly kind: ReviewPlanTarget["kind"] | UnknownValue;
  };
}
export interface PrivatePlan extends Omit<
  ReviewPlan,
  "choice" | "status" | "original" | "lastVerified"
> {
  readonly choice: ReviewPlan["choice"] | UnknownValue;
  readonly status: ReviewPlan["status"] | UnknownValue;
  readonly original: PlanPlacement;
  readonly lastVerified: PlanPlacement;
}

export interface PlanScope extends SessionWriteTarget {
  readonly viewerId: string;
}

export interface SavedItemsAccess {
  readonly scope: PlanScope;
  readonly readOnly: boolean;
  readonly revisionPending: boolean;
}
