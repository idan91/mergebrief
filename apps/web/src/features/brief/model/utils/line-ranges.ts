import type { LineRange } from "brief-core/types";

export function isLineInRanges(
  line: number | undefined,
  ranges: readonly LineRange[],
): boolean {
  return (
    line !== undefined &&
    ranges.some((range) => line >= range.start && line <= range.end)
  );
}

/** Ranges arrive engine-canonical (disjoint, ascending), a plain sum counts. */
export function countRangeLines(ranges: readonly LineRange[]): number {
  return ranges.reduce(
    (total, range) => total + (range.end - range.start + 1),
    0,
  );
}
