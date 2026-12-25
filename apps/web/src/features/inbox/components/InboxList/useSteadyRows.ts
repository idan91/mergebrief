import {
  useCallback,
  useEffect,
  useState,
  type FocusEvent,
  type PointerEvent,
  type RefObject,
} from "react";

import { isInsideMenuOrDialog } from "../../../../utils/overlay-target";
import type { FoldSplit } from "../../utils";
import type { RowsRead } from "./types";
import { hasDroppedRow, keepStoredRows, placeInStoredOrder } from "./utils";

export interface SteadyRows extends FoldSplit {
  /** A row that left the list is still shown, as it was before the live read. */
  readonly showsDroppedRow: boolean;
  readonly handlePointerEnter: () => void;
  readonly handlePointerLeave: (event: PointerEvent<HTMLElement>) => void;
  readonly holdForFocus: () => void;
  readonly releaseFocus: (event: FocusEvent<HTMLElement>) => void;
  /** Lets the rows move under the reviewer, who just acted on one. */
  readonly release: () => void;
}

/**
 * The rows to render. The live read lands about when a reviewer aims at the
 * stored rows, so while the pointer or the focus is in the list its answer
 * updates them in place; the rows move once both leave, or with the next read.
 */
export function useSteadyRows(
  read: RowsRead,
  listsRef: RefObject<HTMLElement | null>,
): SteadyRows {
  const [pointerInside, setPointerInside] = useState(false);
  const [focusInside, setFocusInside] = useState(false);
  const [stored, setStored] = useState(() =>
    keepStoredRows(undefined, read, false),
  );
  const kept = keepStoredRows(stored, read, pointerInside || focusInside);
  if (kept !== stored) {
    setStored(kept);
  }

  // A pointer or a focus in the list before hydration fires no event.
  useEffect(() => {
    const lists = listsRef.current;
    setPointerInside(lists?.matches(":hover") ?? false);
    setFocusInside(lists?.contains(document.activeElement) ?? false);
  }, [listsRef]);

  const sides =
    kept === undefined ? read.sides : placeInStoredOrder(kept.sides, read);
  // Stable: the list's memoized row handlers depend on it.
  const release = useCallback((): void => {
    setPointerInside(false);
    setFocusInside(false);
  }, []);
  // A finger leaves before its tap clicks, and rows that moved in between
  // would take the click, so a touch holds them until the next read.
  function handlePointerLeave(event: PointerEvent<HTMLElement>): void {
    if (event.pointerType !== "touch") {
      setPointerInside(false);
    }
  }
  // A row's menu is an overlay outside the list, and focus is briefly nowhere
  // on its way there.
  function releaseFocus(event: FocusEvent<HTMLElement>): void {
    const next = event.relatedTarget;
    const nearRows =
      next === null ||
      event.currentTarget.contains(next) ||
      isInsideMenuOrDialog(next);
    if (!nearRows) {
      setFocusInside(false);
    }
  }
  return {
    ...sides,
    showsDroppedRow: kept !== undefined && hasDroppedRow(kept.sides, read),
    handlePointerEnter: () => setPointerInside(true),
    handlePointerLeave,
    holdForFocus: () => setFocusInside(true),
    releaseFocus,
    release,
  };
}
