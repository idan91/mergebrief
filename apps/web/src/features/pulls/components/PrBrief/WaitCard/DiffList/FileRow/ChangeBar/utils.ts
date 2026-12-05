/** The narrowest a bar draws, so a one-line change still shows beside a large one. */
const SMALLEST_SHARE = 0.06;

/**
 * How much of its track a file's bar fills, against the largest change beside
 * it. Square-rooted so a small file still reads next to a large one.
 */
export function measureChangeShare(
  changedLines: number,
  largestChange: number,
): number {
  const share = Math.sqrt(changedLines / Math.max(1, largestChange));
  return Math.min(1, Math.max(SMALLEST_SHARE, share));
}
