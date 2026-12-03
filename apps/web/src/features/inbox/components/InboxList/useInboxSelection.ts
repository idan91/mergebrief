import { useCallback, useState } from "react";

import { useCommittedRef } from "@web/hooks/useCommittedRef";
import type { InboxItem } from "../../types";
import { readRowKey } from "../../utils";

export interface InboxSelection {
  /** The ticked rows still on the page, in the page's order. */
  readonly selectedItems: readonly InboxItem[];
  readonly allSelected: boolean;
  /** Some rows ticked, not every one: the page checkbox reads mixed. */
  readonly someSelected: boolean;
  readonly isSelected: (item: InboxItem) => boolean;
  /** With `range`, every row between the last ticked row and this one takes `checked`. */
  readonly setSelected: (
    item: InboxItem,
    checked: boolean,
    range?: boolean,
  ) => void;
  /** Tick every row on the page, or clear them all. */
  readonly selectPage: (checked: boolean) => void;
  /** Untick the rows that went; every other tick stays. */
  readonly remove: (gone: readonly InboxItem[]) => void;
  readonly clear: () => void;
}

const NONE: ReadonlySet<string> = new Set();

interface Ticks {
  readonly keys: ReadonlySet<string>;
  /** The last row ticked one at a time; a range tick spans from it. */
  readonly anchor: string | undefined;
}

const NO_TICKS: Ticks = { keys: NONE, anchor: undefined };

/** The row keys from the anchor to the target, inclusive; none when either left the page. */
function readSpan(
  items: readonly InboxItem[],
  anchor: string | undefined,
  target: string,
): readonly string[] | undefined {
  if (anchor === undefined) {
    return undefined;
  }
  const keys = items.map(readRowKey);
  const from = keys.indexOf(anchor);
  const to = keys.indexOf(target);
  if (from < 0 || to < 0) {
    return undefined;
  }
  return keys.slice(Math.min(from, to), Math.max(from, to) + 1);
}

/**
 * Which rows are ticked, keyed by row identity so a re-read keeps them; a
 * row that left the page leaves the selection with it, and another page of
 * the search starts with none. A bulk action removes the rows that went and
 * nothing else, so a tick or a clear made while it ran survives it.
 */
export function useInboxSelection(
  items: readonly InboxItem[],
  pageKey: string,
): InboxSelection {
  const [ticks, setTicks] = useState(NO_TICKS);
  // The ticks belong to one page of one search, so the render that sees
  // another page key drops them. Mount clears nothing: a box ticked before
  // hydration keeps its tick.
  const [tickedPageKey, setTickedPageKey] = useState(pageKey);
  if (tickedPageKey !== pageKey) {
    setTickedPageKey(pageKey);
    setTicks(NO_TICKS);
  }
  const { keys } = ticks;
  const itemsRef = useCommittedRef(items);
  const selectedItems = items.filter((item) => keys.has(readRowKey(item)));
  const allSelected = items.length > 0 && selectedItems.length === items.length;
  const someSelected = selectedItems.length > 0 && !allSelected;

  const clear = useCallback((): void => {
    setTicks(NO_TICKS);
  }, []);
  const setSelected = useCallback(
    (item: InboxItem, checked: boolean, range = false): void => {
      const key = readRowKey(item);
      const rows = itemsRef.current;
      setTicks((current) => {
        const span = range ? readSpan(rows, current.anchor, key) : undefined;
        const next = new Set(current.keys);
        for (const rowKey of span ?? [key]) {
          if (checked) {
            next.add(rowKey);
          } else {
            next.delete(rowKey);
          }
        }
        return { keys: next, anchor: key };
      });
    },
    [itemsRef],
  );
  const remove = useCallback((gone: readonly InboxItem[]): void => {
    const goneKeys = new Set(gone.map(readRowKey));
    setTicks((current) => {
      const next = new Set(current.keys);
      for (const key of goneKeys) {
        next.delete(key);
      }
      return { keys: next, anchor: current.anchor };
    });
  }, []);

  return {
    selectedItems,
    allSelected,
    someSelected,
    isSelected: (item) => keys.has(readRowKey(item)),
    setSelected,
    selectPage: (checked) => {
      const pageKeys = checked ? new Set(items.map(readRowKey)) : NONE;
      setTicks({ keys: pageKeys, anchor: undefined });
    },
    remove,
    clear,
  };
}
