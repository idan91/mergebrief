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

interface PinnedGroup {
  index: number | undefined;
  focusTarget: HTMLElement | undefined;
}

export function readPinnedGroup(
  anchors: readonly GroupAnchors[],
  row: DOMRect,
): PinnedGroup {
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
  const last = group && findGroupEnd(group);
  const visible = last && last.getBoundingClientRect().bottom > row.bottom;
  if (visible) {
    return { index, focusTarget: group?.heading };
  }

  // Between groups the first heading still below the pin is the same in both directions.
  const focusTarget = anchors[start]?.heading ?? last;
  return { index: undefined, focusTarget };
}
