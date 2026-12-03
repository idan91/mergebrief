import type { BlockEdges } from "./types";

/** How far a scroller must move to show a row past one of its edges: zero for a row in view. */
export function measureRevealShift(
  row: BlockEdges,
  scroller: BlockEdges,
): number {
  if (row.top < scroller.top) {
    return row.top - scroller.top;
  }
  if (row.bottom > scroller.bottom) {
    return row.bottom - scroller.bottom;
  }
  return 0;
}
