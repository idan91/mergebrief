function readCell(row: readonly number[], index: number): number {
  return row[index] ?? Number.POSITIVE_INFINITY;
}

/**
 * How many single-character edits turn `left` into `right`: an insert, a
 * delete, a swap of one character for another, or two neighbours changing
 * places, each counted once.
 */
export function measureEditDistance(left: string, right: string): number {
  let beforePrevious: number[] = [];
  let previous = Array.from({ length: right.length + 1 }, (_, index) => index);
  for (let row = 1; row <= left.length; row += 1) {
    const current = [row];
    for (let column = 1; column <= right.length; column += 1) {
      const isSame = left[row - 1] === right[column - 1];
      const substituted = readCell(previous, column - 1) + (isSame ? 0 : 1);
      const deleted = readCell(previous, column) + 1;
      const inserted = readCell(current, column - 1) + 1;
      let best = Math.min(substituted, deleted, inserted);
      const isTransposed =
        row > 1 &&
        column > 1 &&
        left[row - 1] === right[column - 2] &&
        left[row - 2] === right[column - 1];
      if (isTransposed) {
        best = Math.min(best, readCell(beforePrevious, column - 2) + 1);
      }
      current.push(best);
    }
    beforePrevious = previous;
    previous = current;
  }
  return readCell(previous, right.length);
}
