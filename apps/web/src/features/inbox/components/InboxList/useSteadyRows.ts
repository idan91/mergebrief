import { useCallback, useEffect, useState, type RefObject } from "react";

import type { FoldSplit } from "../../utils";
import type { RowsRead } from "./types";
import { keepStoredRows, placeInStoredOrder } from "./utils";

export interface SteadyRows extends FoldSplit {
  readonly handlePointerEnter: () => void;
  readonly handlePointerLeave: () => void;
  /** Lets the rows move under the pointer: the reviewer just acted on one. */
  readonly release: () => void;
}

/**
 * The rows to render. The live read lands about when a reviewer aims at the
 * stored rows, so while the pointer is over the list its answer updates them
 * in place; the rows move once the pointer leaves, or with the next read.
 */
export function useSteadyRows(
  read: RowsRead,
  listsRef: RefObject<HTMLElement | null>,
): SteadyRows {
  const [pointerInside, setPointerInside] = useState(false);
  const [stored, setStored] = useState(() =>
    keepStoredRows(undefined, read, false),
  );
  const kept = keepStoredRows(stored, read, pointerInside);
  if (kept !== stored) {
    setStored(kept);
  }

  // A pointer at rest over the list before hydration fires no enter event.
  useEffect(() => {
    setPointerInside(listsRef.current?.matches(":hover") ?? false);
  }, [listsRef]);

  const sides =
    kept === undefined ? read.sides : placeInStoredOrder(kept.sides, read);
  // Stable: the list's memoized row handlers depend on it.
  const leave = useCallback((): void => setPointerInside(false), []);
  return {
    ...sides,
    handlePointerEnter: () => setPointerInside(true),
    handlePointerLeave: leave,
    release: leave,
  };
}
