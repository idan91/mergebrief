import { queryOptions } from "@tanstack/react-query";
import { EXPECTED_VIEWER_HEADER, ProductQueryIds } from "contract";
import { request } from "@web/data/request";
import { savedItemsSchema } from "./schemas";
import type { SavedItemsScope } from "./types";

/** How long a list just read, or just written, serves the steps after it. */
export const SAVED_ITEMS_FRESH_MS = 15_000;

export function buildSavedItemsQueryOptions(scope: SavedItemsScope) {
  const { repoId, prNumber, base, head, viewerId } = scope;
  return queryOptions({
    queryKey: ["saved-items", viewerId, repoId, prNumber, base, head],
    gcTime: 0,
    retry: false,
    queryFn: ({ signal }) =>
      request(
        ProductQueryIds.READ_SAVED_ITEMS,
        {
          params: { repoId, prNumber },
          query: { base, head },
          headers: { [EXPECTED_VIEWER_HEADER]: scope.viewerId },
          signal,
        },
        savedItemsSchema,
      ),
    // Every step through the brief redraws a bookmark or writes the address.
    staleTime: SAVED_ITEMS_FRESH_MS,
    refetchOnWindowFocus: "always",
    refetchOnReconnect: "always",
  });
}
