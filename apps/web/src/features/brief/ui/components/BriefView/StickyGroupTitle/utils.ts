interface GroupAnchors {
  heading: HTMLElement | undefined;
  section: HTMLElement | undefined;
  lastChunkId: string | undefined;
}

/** The last chunk can unmount outside the virtual window. The section keeps its place. */
function findGroupEnd(anchors: GroupAnchors) {
  const { lastChunkId, section } = anchors;
  if (lastChunkId === undefined) {
    return section;
  }
  const last = document.getElementById(lastChunkId) ?? section;
  return last;
}

export function findPinnedGroupIndex(
  anchors: readonly GroupAnchors[],
  row: DOMRect,
): number {
  let start = 0;
  let end = anchors.length;
  while (start < end) {
    const middle = Math.floor((start + end) / 2);
    const heading = anchors[middle]?.heading;
    const bounds = heading?.getBoundingClientRect();
    const passed = bounds && bounds.bottom <= row.top;
    if (passed) {
      start = middle + 1;
    } else {
      end = middle;
    }
  }

  const index = start - 1;
  const group = anchors[index];
  if (!group) {
    return -1;
  }
  const last = findGroupEnd(group);
  const visible = last && last.getBoundingClientRect().bottom > row.bottom;
  const pinned = visible ? index : -1;
  return pinned;
}
