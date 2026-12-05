import type { TFunction } from "i18next";

import { LINE_CELL_SELECTOR } from "@web/components/DiffRows/consts";
import { DiffViews, type DiffView } from "@web/components/DiffRows/types";
import { readLargestChange, sumChangedFiles } from "../changed-files";
import { readSharedRoot } from "../changed-files/tree";
import type { ChangedFile } from "../changed-files/types";
import {
  FILE_ROW_ID_PREFIX,
  OPEN_BY_DEFAULT_ROW_BUDGET,
  PINNED_ROW_SELECTOR,
} from "./consts";
import {
  FilesReadStates,
  type ChangedFilesSummary,
  type FilesReadFacts,
  type FilesReadState,
  type FilesTally,
  type KeptDiffFacts,
  type OpenByPath,
} from "./types";

function countDiffRows(files: readonly ChangedFile[]): number {
  return files.reduce((sum, file) => sum + file.rows.length, 0);
}

export function summarizeChangedFiles(
  files: readonly ChangedFile[],
): ChangedFilesSummary {
  return {
    totals: sumChangedFiles(files),
    root: readSharedRoot(files),
    largestChange: readLargestChange(files),
    chunkSizes: files.map((file) => ({
      file: file.path,
      rowCount: file.rows.length,
    })),
    opensByDefault: countDiffRows(files) <= OPEN_BY_DEFAULT_ROW_BUDGET,
  };
}

/**
 * The last span's diff stands in for a span's first read only. Once that read
 * has failed, a retry is a fresh load: the old files coming back would say
 * the new diff had arrived.
 */
export function isKeptDiffExpired(read: KeptDiffFacts): boolean {
  return read.isPlaceholderData && read.errorUpdateCount > 0;
}

export function selectFilesReadState(facts: FilesReadFacts): FilesReadState {
  if (!facts.hasSpan) {
    return FilesReadStates.IDLE;
  }
  if (facts.isPending) {
    return FilesReadStates.PENDING;
  }
  if (facts.canRetry) {
    return FilesReadStates.TIMED_OUT;
  }
  if (facts.isError || facts.fileCount === 0) {
    return FilesReadStates.UNAVAILABLE;
  }
  return FilesReadStates.READY;
}

const RAIL_STATES: ReadonlySet<FilesReadState> = new Set([
  FilesReadStates.PENDING,
  FilesReadStates.READY,
]);

/**
 * The page keeps the rail's column from the moment files are on their way,
 * so the status does not jump sideways when they land; a read that will show
 * no file gives the column back.
 */
export function holdsFileRail(state: FilesReadState): boolean {
  return RAIL_STATES.has(state);
}

export function readOpen(
  openByPath: OpenByPath,
  path: string,
  fallback: boolean,
): boolean {
  return Object.hasOwn(openByPath, path) ? openByPath[path] === true : fallback;
}

export function setEveryOpen(
  files: readonly ChangedFile[],
  open: boolean,
): OpenByPath {
  return Object.fromEntries(files.map((file) => [file.path, open]));
}

/** The set with one member flipped: added when absent, dropped when held. */
export function toggleMember(
  members: ReadonlySet<string>,
  member: string,
): ReadonlySet<string> {
  const next = new Set(members);
  if (!next.delete(member)) {
    next.add(member);
  }
  return next;
}

/** A file row's DOM id: a path holds characters an id cannot, so it rides encoded. */
export function toFileRowId(path: string): string {
  return `${FILE_ROW_ID_PREFIX}${encodeURIComponent(path)}`;
}

/** The file one step from the current one in the shown order; none past either end. */
export function stepFile(
  files: readonly ChangedFile[],
  current: string | undefined,
  step: number,
): string | undefined {
  const index = files.findIndex((file) => file.path === current);
  if (index === -1) {
    return files[0]?.path;
  }
  return files[index + step]?.path;
}

/** A fractional scroll offset rounds within this much of the page's end. */
const PAGE_END_SLACK_PX = 1;

/** The page scrolls no further down. */
export function isPageAtEnd(): boolean {
  const viewportBottom = window.innerHeight + window.scrollY;
  const pageEnd = document.documentElement.scrollHeight - PAGE_END_SLACK_PX;
  return viewportBottom >= pageEnd;
}

/** Where the pinned track bar ends in the viewport; the top when no bar is drawn. */
export function readBarBottom(bar: Element | null): number {
  return bar === null ? 0 : bar.getBoundingClientRect().bottom;
}

function isUsableField(
  field: HTMLInputElement | null,
): field is HTMLInputElement {
  return field !== null && field.getAttribute("aria-disabled") !== "true";
}

/**
 * Focuses the first field that takes focus and selects its text, and says
 * whether one did. The page draws one filter field per layout and hides the
 * other, and a hidden field refuses focus. A field with nothing to filter
 * yet is passed over.
 */
export function focusFirstShown(
  fields: readonly (HTMLInputElement | null)[],
): boolean {
  for (const field of fields.filter(isUsableField)) {
    field.focus();
    if (document.activeElement === field) {
      field.select();
      return true;
    }
  }
  return false;
}

export function formatFilesTally(t: TFunction, tally: FilesTally): string {
  if (!tally.isFiltering) {
    return t("pulls.wait.files.count", { count: tally.total });
  }
  return t("pulls.wait.files.countOf", {
    shown: tally.shown,
    count: tally.total,
  });
}

/** The first of `boxes`, which run down the page in order, to end below `edge`. */
export function findFirstBelow<Box extends Element>(
  boxes: readonly Box[],
  edge: number,
): Box | undefined {
  let low = 0;
  let high = boxes.length;
  while (low < high) {
    const middle = Math.floor((low + high) / 2);
    const endsBelow =
      (boxes[middle]?.getBoundingClientRect().bottom ?? edge) > edge;
    if (endsBelow) {
      high = middle;
    } else {
      low = middle + 1;
    }
  }
  return boxes[low];
}

/**
 * The first numbered line of an open file to show below its pinned row: the
 * line a reader partway down the file is on. Absent for a closed file, or
 * one whose lines have all scrolled past.
 */
export function findReadLine(file: Element): Element | undefined {
  const pinnedRow = file.querySelector(PINNED_ROW_SELECTOR);
  if (pinnedRow === null) {
    return undefined;
  }
  const cells = Array.from(file.querySelectorAll(LINE_CELL_SELECTOR));
  return findFirstBelow(cells, pinnedRow.getBoundingClientRect().bottom);
}

/** The view the list draws: the chosen one, unified where two sides have no room. */
export function resolveDrawnView(
  chosen: DiffView,
  wideEnough: boolean,
): DiffView {
  return chosen === DiffViews.SPLIT && wideEnough
    ? DiffViews.SPLIT
    : DiffViews.UNIFIED;
}
