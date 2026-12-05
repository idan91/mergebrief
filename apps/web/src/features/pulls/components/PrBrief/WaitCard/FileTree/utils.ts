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

/** Characters of a folded prefix a long name may never squeeze out. */
const PREFIX_FLOOR_CHARS = 4;

/** How many of a folded prefix's characters stay on the row: all of a short one, the first few of a long one. */
export function measurePrefixFloor(prefix: string): number {
  return Math.min(prefix.length, PREFIX_FLOOR_CHARS);
}
