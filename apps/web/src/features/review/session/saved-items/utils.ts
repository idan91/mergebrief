import { SavedItemStatuses, type SavedItemTarget } from "types/reviews";

import { UnknownValues } from "@web/utils/open-enum/types";
import type { SavedItemsScope, WireSavedItem } from "./types";

/** The server found this item's change on the revision the scope names. */
export function isPlaced(item: WireSavedItem, scope: SavedItemsScope): boolean {
  const { status, lastVerified } = item;
  const { baseSha, headSha } = lastVerified.revision;
  const matched =
    status !== SavedItemStatuses.PROVISIONAL &&
    status !== UnknownValues.UNKNOWN;
  return matched && baseSha === scope.base && headSha === scope.head;
}

/** A group can hold several items made outside this screen; the oldest is its bookmark. */
export function findSavedItem(
  items: readonly WireSavedItem[],
  scope: SavedItemsScope,
  target: SavedItemTarget,
): WireSavedItem | undefined {
  return items.find((item) => {
    const { kind, id } = item.lastVerified.target;
    return kind === target.kind && id === target.id && isPlaced(item, scope);
  });
}
