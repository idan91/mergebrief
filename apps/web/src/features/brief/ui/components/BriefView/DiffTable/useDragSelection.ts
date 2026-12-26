import { type RefObject, useEffect, useState } from "react";

import type { DiffView, SplitSide } from "@web/components/DiffRows/types";
import type { DiffLine } from "@web/utils/diffTokens/types";
import type { DragMode, RangeDrag } from "./types";

export interface DragSelectionInput {
  /** The row model a drag belongs to; a change under it ends the drag. */
  chunkDiff: DiffLine[] | undefined;
  resolvedView: DiffView;
  tableRef: RefObject<HTMLTableElement | null>;
}

/** A drag, tagged with the row model it was resolved against. */
interface HeldDrag {
  drag: RangeDrag;
  chunkDiff: DiffLine[] | undefined;
  resolvedView: DiffView;
}

export interface DragSelectionControl {
  readonly inFlight: RangeDrag | undefined;
  readonly beginDrag: (
    index: number,
    side: SplitSide | undefined,
    mode: DragMode,
  ) => void;
  readonly moveDrag: (index: number, side: SplitSide | undefined) => void;
  readonly clearDrag: () => void;
  readonly markSelectingSide: (side: SplitSide) => void;
}

/**
 * The range-anchoring drag in flight, if any. A text selection begun on one
 * side rides the table as an attribute set by hand, because a state write
 * on the pointer-down of a text selection would re-render every row.
 */
export function useDragSelection({
  chunkDiff,
  resolvedView,
  tableRef,
}: DragSelectionInput): DragSelectionControl {
  const [held, setHeld] = useState<HeldDrag | undefined>(undefined);
  // The row model a drag was resolved against can change under it: the view
  // toggle is a keyboard shortcut and can fire mid-drag, and a revision
  // switch rebuilds the rows. Either way the drag goes with the model it
  // belonged to, rather than anchoring a comment on rows it never covered.
  const heldOnTheseRows =
    held !== undefined &&
    held.chunkDiff === chunkDiff &&
    held.resolvedView === resolvedView;
  const inFlight = heldOnTheseRows ? held.drag : undefined;
  // Dropped, not just unread: the same rows coming back must not revive it.
  if (held !== undefined && !heldOnTheseRows) {
    setHeld(undefined);
  }
  const dragging = inFlight !== undefined;

  const clearDrag = () => {
    setHeld(undefined);
  };

  useEffect(() => {
    tableRef.current?.removeAttribute("data-selecting");
  }, [chunkDiff, resolvedView, tableRef]);

  // Reset the drag when the mouse is released anywhere. Without this, releasing
  // outside a commentable row leaves the selection highlight stuck on.
  useEffect(() => {
    if (!dragging) {
      return;
    }
    const reset = () => {
      setHeld(undefined);
    };
    window.addEventListener("mouseup", reset);
    return () => window.removeEventListener("mouseup", reset);
  }, [dragging]);

  useEffect(() => {
    const release = () => tableRef.current?.removeAttribute("data-selecting");
    window.addEventListener("mouseup", release);
    return () => window.removeEventListener("mouseup", release);
  }, [tableRef]);

  const beginDrag = (
    index: number,
    side: SplitSide | undefined,
    mode: DragMode,
  ) => {
    const drag = {
      mode,
      start: index,
      startSide: side,
      current: index,
      currentSide: side,
    };
    setHeld({ drag, chunkDiff, resolvedView });
  };
  // Entering the other cell of the row the pointer is already on keeps the
  // same state, so the table does not re-render.
  const moveDrag = (index: number, side: SplitSide | undefined) => {
    setHeld((current) => {
      if (current === undefined) {
        return undefined;
      }
      const { drag } = current;
      const samePosition = drag.current === index && drag.currentSide === side;
      if (samePosition) {
        return current;
      }
      return {
        ...current,
        drag: { ...drag, current: index, currentSide: side },
      };
    });
  };
  const markSelectingSide = (side: SplitSide) => {
    tableRef.current?.setAttribute("data-selecting", side);
  };

  return {
    inFlight,
    beginDrag,
    moveDrag,
    clearDrag,
    markSelectingSide,
  };
}
