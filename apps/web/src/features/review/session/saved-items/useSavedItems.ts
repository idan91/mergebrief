import { useQuery } from "@tanstack/react-query";

import { buildSavedItemsQueryOptions } from "./queries";
import type { SavedItemsScope, WireSavedItem } from "./types";
import { isSavedItemsAccessDenied } from "./writes";

export interface SavedItemsRead {
  /** Undefined until the first read lands, and once the server refuses one. */
  items: readonly WireSavedItem[] | undefined;
  loading: boolean;
  /** The read failed for a reviewer who may have saved items; never a refusal. */
  failed: boolean;
}

export function useSavedItems(
  scope: SavedItemsScope,
  enabled = true,
): SavedItemsRead {
  const query = useQuery({ ...buildSavedItemsQueryOptions(scope), enabled });
  const denied = isSavedItemsAccessDenied(query.error);
  return {
    items: denied ? undefined : query.data?.items,
    loading: query.isPending,
    failed: query.isLoadingError && !denied,
  };
}
