/** Headings stay mounted in reading order even when the chunks between them are windowed. */
export function findPinnedGroupIndex(
  headings: readonly (HTMLElement | null)[],
  viewport: DOMRect,
): number {
  let start = 0;
  let end = headings.length;
  while (start < end) {
    const middle = Math.floor((start + end) / 2);
    const heading = headings[middle];
    const bounds = heading?.getBoundingClientRect();
    if (bounds && bounds.bottom <= viewport.top) {
      start = middle + 1;
    } else if (bounds && bounds.top < viewport.bottom) {
      return -1;
    } else {
      end = middle;
    }
  }
  return start - 1;
}
