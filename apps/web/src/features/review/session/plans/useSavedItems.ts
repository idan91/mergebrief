import { useQuery } from "@tanstack/react-query";

import { buildReviewPlansQueryOptions } from "./queries";
import type { PlanScope, PrivatePlan } from "./types";
import { isPlanAccessDenied } from "./writes";

export interface SavedItemsRead {
  /** Undefined until the first read lands, and once the server refuses one. */
  items: readonly PrivatePlan[] | undefined;
  loading: boolean;
}

export function useSavedItems(
  scope: PlanScope,
  enabled = true,
): SavedItemsRead {
  const query = useQuery({ ...buildReviewPlansQueryOptions(scope), enabled });
  const denied = isPlanAccessDenied(query.error);
  return {
    items: denied ? undefined : query.data?.plans,
    loading: query.isPending,
  };
}
