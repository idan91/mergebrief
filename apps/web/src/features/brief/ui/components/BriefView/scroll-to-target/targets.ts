import { findRowByLine } from "@web/components/DiffRows/utils";
import { revisionJumpSelector } from "../../../../model/comparison/runs";
import {
  readNumericCssVar,
  STICKY_STACK_HEIGHT_VAR,
} from "@web/utils/css-vars";
import {
  PINNED_GROUP_HEIGHT_VAR,
  PINNED_GROUP_SIZE_VAR,
  CHUNK_HEAD_GAP_VAR,
  CHUNK_SCROLL_GAP_VAR,
  deriveGroupHeadingId,
  deriveGroupSectionId,
} from "../utils";
import { CONVERSATION_THREAD_ATTRIBUTE } from "./consts";
import { CHUNK_SCROLL_GAP_PX } from "./engine/consts";
import {
  ScrollActionKinds,
  type MountedTarget,
  type ScrollAction,
  type ScrollReading,
} from "./engine/types";
import { startTimedScroll, stopTimedScroll } from "./timed-scroll";
import {
  ScrollTargetKinds,
  type ChunkScrollTarget,
  type ConversationScrollTarget,
  type RowScrollTarget,
  type ScrollActionInput,
  type ScrollTarget,
  type ScrollTargetKind,
} from "./types";

/** Where an under-stack jump places a chunk head, read from the page. */
export function readUnderStackTop(): number {
  const underStackTop =
    readNumericCssVar(STICKY_STACK_HEIGHT_VAR) +
    readNumericCssVar(CHUNK_HEAD_GAP_VAR, CHUNK_SCROLL_GAP_PX);
  return underStackTop;
}

/**
 * The line the reader's chunk is read at: where an under-stack jump places a
 * head, so a scroll never hands the position to the chunk above it. A stack
 * that covers the placed head (the sideways row) keeps the line at its lower
 * edge, so a chunk gone behind it hands over.
 */
export function readReadingLine(): number {
  const readingLine = Math.max(
    readUnderStackTop() + 1,
    readNumericCssVar(STICKY_STACK_HEIGHT_VAR) - 1,
  );
  return readingLine;
}

/** The chunk whose card holds the target; undefined outside the chunk lists. */
export function deriveTargetChunkId(target: ScrollTarget): string | undefined {
  if (target.kind === ScrollTargetKinds.GROUP) {
    return undefined;
  }
  if (target.kind === ScrollTargetKinds.SECTION) {
    return undefined;
  }
  return target.chunkId;
}

/**
 * The row inside the chunk's own card: a thread renders again in every
 * sibling span that shows its line, so the search never leaves the card.
 */
function findTargetRow(
  chunkId: string,
  row: ConversationScrollTarget,
): HTMLElement | null {
  const card = document.getElementById(chunkId);
  if (card === null) {
    return null;
  }
  if ("threadId" in row) {
    return card.querySelector<HTMLElement>(
      `[${CONVERSATION_THREAD_ATTRIBUTE}="${String(row.threadId)}"]`,
    );
  }

  return findRowByLine(card, row.side, row.line);
}

/** Kept-warm panes keep their DOM: only a rail outside a hidden pane counts. */
function findVisibleRail(railKey: string): HTMLElement | null {
  const rails = document.querySelectorAll<HTMLElement>(
    revisionJumpSelector(railKey),
  );
  for (const rail of rails) {
    if (rail.closest("[hidden]") === null) {
      return rail;
    }
  }
  return null;
}

function findScrollElementOrNull(target: ScrollTarget): HTMLElement | null {
  if (target.kind === ScrollTargetKinds.GROUP) {
    return document.getElementById(deriveGroupSectionId(target.groupId));
  }
  if (target.kind === ScrollTargetKinds.SECTION) {
    return document.getElementById(target.sectionId);
  }
  if (target.kind === ScrollTargetKinds.ROW) {
    return findTargetRow(target.chunkId, target.row);
  }
  if (target.kind === ScrollTargetKinds.RAIL) {
    return findVisibleRail(target.railKey);
  }
  return document.getElementById(target.chunkId);
}

/** The element the scroll goes to, once it is mounted. */
export function findScrollElement(
  target: ScrollTarget,
): HTMLElement | undefined {
  return findScrollElementOrNull(target) ?? undefined;
}

/**
 * The cached element while it is still mounted and visible, so a watch does
 * not query the DOM every frame; otherwise a fresh lookup.
 */
export function refindScrollElement(
  target: ScrollTarget,
  cached: HTMLElement | undefined,
): HTMLElement | undefined {
  const live =
    cached?.isConnected === true && cached.closest("[hidden]") === null;
  if (live) {
    return cached;
  }
  return findScrollElement(target);
}

/**
 * A group hands focus to its heading, a section and a thread to their
 * disclosure; a line's row gets a one-off tab stop only when it has none, so
 * an expanded row and a rail's button keep their own.
 */
function findFocusElement(
  target: ScrollTarget,
  element: HTMLElement,
): HTMLElement | null {
  if (target.kind === ScrollTargetKinds.GROUP) {
    return document.getElementById(deriveGroupHeadingId(target.groupId));
  }
  if (target.kind === ScrollTargetKinds.SECTION) {
    return element.querySelector("button") ?? element;
  }
  if (target.kind !== ScrollTargetKinds.ROW) {
    return element;
  }
  if ("threadId" in target.row) {
    return element.querySelector("button") ?? element;
  }
  if (!element.hasAttribute("tabindex")) {
    element.tabIndex = -1;
  }
  return element;
}

export function focusScrollTarget(
  target: ScrollTarget,
  element: HTMLElement,
): void {
  findFocusElement(target, element)?.focus({ preventScroll: true });
}

/** A row that never rendered concedes to its card, when the card is mounted. */
export function findFallbackCard(
  target: ScrollTarget,
  arrived: boolean,
): ChunkScrollTarget | undefined {
  const concedes = !arrived && target.kind === ScrollTargetKinds.ROW;
  if (!concedes) {
    return undefined;
  }
  return findMountedCard(target);
}

function findMountedCard(
  target: RowScrollTarget,
): ChunkScrollTarget | undefined {
  if (document.getElementById(target.chunkId) === null) {
    return undefined;
  }
  return { kind: ScrollTargetKinds.CHUNK, chunkId: target.chunkId };
}

function readMountedTarget(
  element: HTMLElement | undefined,
): MountedTarget | undefined {
  if (element === undefined) {
    return undefined;
  }
  const { top, bottom } = element.getBoundingClientRect();
  // Attribute check, not getClientRects: jsdom has no layout, so a rect
  // check would also veto every legitimate test scroll.
  return { top, bottom, hidden: element.closest("[hidden]") !== null };
}

function readDestinationStackHeight(kind: ScrollTargetKind): number {
  const current = readNumericCssVar(STICKY_STACK_HEIGHT_VAR);
  const underHeading =
    kind === ScrollTargetKinds.GROUP || kind === ScrollTargetKinds.SECTION;
  const atChunk = kind === ScrollTargetKinds.CHUNK;
  if (!underHeading && !atChunk) {
    return current;
  }

  const pinned = readNumericCssVar(PINNED_GROUP_HEIGHT_VAR);
  const destination = atChunk ? readNumericCssVar(PINNED_GROUP_SIZE_VAR) : 0;
  const height = current - pinned + destination;
  return height;
}

export function readScrollState(
  element: HTMLElement | undefined,
  targetKind: ScrollTargetKind,
): ScrollReading {
  const gapVar =
    targetKind === ScrollTargetKinds.CHUNK
      ? CHUNK_HEAD_GAP_VAR
      : CHUNK_SCROLL_GAP_VAR;
  return {
    target: readMountedTarget(element),
    scrollY: window.scrollY,
    viewportHeight: window.innerHeight,
    stackHeight: readDestinationStackHeight(targetKind),
    scrollGap: readNumericCssVar(gapVar, CHUNK_SCROLL_GAP_PX),
  };
}

/**
 * A target outside the chunk lists, or one whose card is mounted, waits for
 * its own mount; otherwise the windows bring its chunk near or refuse it.
 */
function askChunkWindows(input: ScrollActionInput): boolean {
  if (input.chunkId === undefined) {
    return true;
  }
  if (document.getElementById(input.chunkId) !== null) {
    return true;
  }
  return input.chunkWindows?.scrollToChunk(input.chunkId) === true;
}

/**
 * False when the scroll action ends the scroll: the windows refused the
 * chunk. Any action that moves the page takes it from a timed scroll still
 * running, so the two never write the scroll position against each other.
 */
export function performScrollAction(
  action: ScrollAction,
  input: ScrollActionInput,
): boolean {
  if (action.kind === ScrollActionKinds.WAIT) {
    return true;
  }
  if (action.kind === ScrollActionKinds.TIMED_SCROLL_TO) {
    startTimedScroll(action.top, action.durationMs);
    return true;
  }
  stopTimedScroll();
  if (action.kind === ScrollActionKinds.SCROLL_INTO_VIEW) {
    input.element?.scrollIntoView({
      behavior: action.behavior,
      block: action.block,
    });
    return true;
  }
  if (action.kind === ScrollActionKinds.SCROLL_TO) {
    window.scrollTo({ behavior: action.behavior, top: action.top });
    return true;
  }
  if (action.kind === ScrollActionKinds.SCROLL_BY) {
    window.scrollBy({ behavior: "instant", top: action.top });
    return true;
  }
  return askChunkWindows(input);
}
