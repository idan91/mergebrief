import { buildLineCellSelector } from "@web/components/DiffRows/utils";

import type { ClosedFileLine, FoundLine } from "./types";

function readCharacterTop(text: Node, offset: number): number {
  const range = document.createRange();
  range.setStart(text, offset);
  range.setEnd(text, offset + 1);
  return range.getBoundingClientRect().top;
}

/**
 * The numbered line at the middle of the screen, where the browser's find puts
 * its match; the nearest one when the text does not reach that far.
 */
export function readFoundLine(
  closedText: Element | null,
  lines: readonly ClosedFileLine[],
): FoundLine | undefined {
  const text = closedText?.firstChild;
  if (text === null || text === undefined) {
    return undefined;
  }

  const starts: { lineOnSide: FoundLine["lineOnSide"]; offset: number }[] = [];
  let offset = 0;
  for (const line of lines) {
    if (line.lineOnSide !== undefined) {
      starts.push({ lineOnSide: line.lineOnSide, offset });
    }
    offset += line.text.length + 1;
  }

  const middleOfScreen = window.innerHeight / 2;
  let low = 0;
  let high = starts.length - 1;
  while (low < high) {
    const probe = Math.ceil((low + high) / 2);
    const startsAbove =
      readCharacterTop(text, starts[probe]?.offset ?? 0) <= middleOfScreen;
    if (startsAbove) {
      low = probe;
    } else {
      high = probe - 1;
    }
  }

  const found = starts[low];
  return found === undefined
    ? undefined
    : {
        lineOnSide: found.lineOnSide,
        top: readCharacterTop(text, found.offset),
      };
}

/** Scrolls the page so the line's table row sits where its text sat. */
export function scrollToFoundLine(
  panel: Element,
  found: FoundLine | undefined,
): void {
  if (found === undefined) {
    return;
  }
  const { side, line } = found.lineOnSide;
  const cell = panel.querySelector(buildLineCellSelector(side, line));
  if (cell === null) {
    return;
  }

  const drift = cell.getBoundingClientRect().top - found.top;
  window.scrollBy({ top: drift, behavior: "instant" });
}
