import { SLICE_CONTEXT_ROWS, type ChunkRanges } from "brief-core/chunk-layout";
import { MIN_LINE_DIGITS } from "./consts";

/** Digits the slice's widest line number takes, the context past its last claimed line included. */
export function countLineDigits(ranges: ChunkRanges): number {
  let lastLine = 0;
  for (const range of [...ranges.addedRanges, ...ranges.removedRanges]) {
    lastLine = Math.max(lastLine, range.end);
  }
  const sliceEnd = lastLine + SLICE_CONTEXT_ROWS;

  return Math.max(String(sliceEnd).length, MIN_LINE_DIGITS);
}
