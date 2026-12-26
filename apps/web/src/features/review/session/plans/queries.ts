import { queryOptions } from "@tanstack/react-query";
import { EXPECTED_VIEWER_HEADER, ProductQueryIds } from "contract";
import { request } from "@web/data/request";
import { plansSchema } from "./schemas";
import type { PlanScope } from "./types";

export function buildReviewPlansQueryOptions(scope: PlanScope) {
  const { repoId, prNumber, base, head, viewerId } = scope;
  return queryOptions({
    queryKey: ["review-plans", viewerId, repoId, prNumber, base, head],
    gcTime: 0,
    retry: false,
    queryFn: ({ signal }) =>
      request(
        ProductQueryIds.READ_REVIEW_PLANS,
        {
          params: { repoId, prNumber },
          query: { base, head },
          headers: { [EXPECTED_VIEWER_HEADER]: scope.viewerId },
          signal,
        },
        plansSchema,
      ),
  });
}
