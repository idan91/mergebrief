import { ReviewPlanStatuses, type ReviewPlanTarget } from "types/reviews";

import { UnknownValues } from "@web/utils/open-enum/types";
import type { PlanScope, PrivatePlan } from "./types";

/** The server found this item's change on the revision the scope names. */
export function isPlaced(item: PrivatePlan, scope: PlanScope): boolean {
  const { status, lastVerified } = item;
  const { baseSha, headSha } = lastVerified.revision;
  const matched =
    status !== ReviewPlanStatuses.PROVISIONAL &&
    status !== UnknownValues.UNKNOWN;
  return matched && baseSha === scope.base && headSha === scope.head;
}

/** A group can hold several items made outside this screen; the oldest is its bookmark. */
export function findSavedItem(
  items: readonly PrivatePlan[],
  scope: PlanScope,
  target: ReviewPlanTarget,
): PrivatePlan | undefined {
  return items.find((item) => {
    const { kind, id } = item.lastVerified.target;
    return kind === target.kind && id === target.id && isPlaced(item, scope);
  });
}
