/** Headings stay mounted in reading order even when the chunks between them are windowed. */
export function findPassedHeading(
  headings: readonly (HTMLElement | null)[],
  line: number,
): number {
  let start = 0;
  let end = headings.length;
  while (start < end) {
    const middle = Math.floor((start + end) / 2);
    const heading = headings[middle];
    if (heading && heading.getBoundingClientRect().bottom <= line) {
      start = middle + 1;
    } else {
      end = middle;
    }
  }
  return start - 1;
}
