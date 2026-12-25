import { InboxQueryKeys } from "contract";
import {
  type InboxArchivedFilter,
  InboxArchivedFilters,
  InboxFoldStates,
  type InboxGenerationFilter,
  InboxReviewStates,
  type InboxSort,
  InboxSorts,
  GenerationStatuses,
  PrStates,
  type ValueOf,
} from "types";

import {
  ApiError,
  ApiErrorCodes,
  type ApiErrorCode,
} from "../../data/apiFetch";
import {
  AgeUnits,
  FailureSides,
  InboxEmptinesses,
  TitleSegmentKinds,
  type AgeUnit,
  type FailureSide,
  type InboxCounts,
  type InboxEmptiness,
  type InboxItem,
  type InboxPage,
  type InboxQueryParams,
  SearchMissKinds,
  type SearchMissReason,
  type TitleSegmentKind,
} from "./types";

const FIRST_PAGE = 1;
const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;
const YESTERDAY_MS = 2 * DAY_MS;
const DATE_AFTER_MS = 14 * DAY_MS;

/** The wire query for a set of params; the defaults produce no search at all. */
export function buildInboxSearch(params: InboxQueryParams): string {
  const search = new URLSearchParams();

  if (params.page !== undefined && params.page !== FIRST_PAGE) {
    search.set(InboxQueryKeys.PAGE, String(params.page));
  }
  if (params.sort !== undefined) {
    search.set(InboxQueryKeys.SORT, params.sort);
  }
  if (params.direction !== undefined) {
    search.set(InboxQueryKeys.DIRECTION, params.direction);
  }
  if (params.layout !== undefined) {
    search.set(InboxQueryKeys.LAYOUT, params.layout);
  }
  appendEach(search, InboxQueryKeys.STATE, params.state);
  appendEach(search, InboxQueryKeys.REPO, params.repo);
  appendEach(search, InboxQueryKeys.REVIEW, params.review);
  if (params.author !== undefined) {
    search.set(InboxQueryKeys.AUTHOR, params.author);
  }
  appendEach(search, InboxQueryKeys.INSTALLATION, params.installation);
  if (params.archived !== undefined) {
    search.set(InboxQueryKeys.ARCHIVED, params.archived);
  }
  if (params.generation !== undefined) {
    search.set(InboxQueryKeys.GENERATION, params.generation);
  }
  if (params.q !== undefined) {
    search.set(InboxQueryKeys.SEARCH_TEXT, params.q);
  }

  const text = search.toString();
  return text === "" ? "" : `?${text}`;
}

function appendEach(
  search: URLSearchParams,
  key: string,
  values: readonly string[] | undefined,
): void {
  for (const value of values ?? []) {
    search.append(key, value);
  }
}

const ABOVE_FOLD = new Set<InboxItem["reviewState"]>(
  Object.values(InboxFoldStates),
);

export interface FoldSplit {
  readonly above: readonly InboxItem[];
  readonly below: readonly InboxItem[];
}

/** Rows that need the reviewer first, then the rest; each side keeps the server order. */
export function splitAtFold(items: readonly InboxItem[]): FoldSplit {
  const above = items.filter((item) => needsReviewer(item));
  const below = items.filter((item) => !needsReviewer(item));
  return { above, below };
}

/** A row above the fold, so the title takes Text 1: open, not a draft, in a state that needs the reviewer. */
export function needsReviewer(item: InboxItem): boolean {
  const open = item.state === PrStates.OPEN && !item.draft;
  return open && ABOVE_FOLD.has(item.reviewState);
}

/** The timestamp the age reads, by sort; a missing one falls back to the other. */
export function pickAgeAt(
  item: InboxItem,
  sort: InboxSort,
): string | undefined {
  if (sort === InboxSorts.GENERATED) {
    return item.latestBriefAt ?? item.githubUpdatedAt;
  }
  if (sort === InboxSorts.CREATED) {
    return item.githubCreatedAt ?? item.githubUpdatedAt;
  }
  return item.githubUpdatedAt ?? item.latestBriefAt;
}

export interface Age {
  readonly unit: AgeUnit;
  readonly count: number;
}

/** How long ago a stamp was, in the unit the row prints; past two weeks it is a date. */
export function formatAge(stamp: string, now: Date): Age {
  const then = Date.parse(stamp);
  const elapsed = Number.isNaN(then) ? 0 : Math.max(0, now.getTime() - then);

  if (elapsed < HOUR_MS) {
    return { unit: AgeUnits.MINUTES, count: Math.floor(elapsed / MINUTE_MS) };
  }
  if (elapsed < DAY_MS) {
    return { unit: AgeUnits.HOURS, count: Math.floor(elapsed / HOUR_MS) };
  }
  if (elapsed < YESTERDAY_MS) {
    return { unit: AgeUnits.YESTERDAY, count: 1 };
  }
  const days = Math.floor(elapsed / DAY_MS);
  if (elapsed < DATE_AFTER_MS) {
    return { unit: AgeUnits.DAYS, count: days };
  }
  return { unit: AgeUnits.DATE, count: days };
}

export interface TitleSegment {
  readonly kind: TitleSegmentKind;
  readonly text: string;
}

const CODE_SPAN = /`([^`]+)`/g;

/** GitHub shows a backtick span in a title as code; so does the row. */
export function splitTitleCode(title: string): readonly TitleSegment[] {
  const segments: TitleSegment[] = [];
  let cursor = 0;

  for (const match of title.matchAll(CODE_SPAN)) {
    const code = match[1];
    if (code === undefined) {
      continue;
    }
    if (match.index > cursor) {
      segments.push({
        kind: TitleSegmentKinds.TEXT,
        text: title.slice(cursor, match.index),
      });
    }
    segments.push({ kind: TitleSegmentKinds.CODE, text: code });
    cursor = match.index + match[0].length;
  }

  if (cursor < title.length) {
    segments.push({ kind: TitleSegmentKinds.TEXT, text: title.slice(cursor) });
  }
  return segments;
}

/** The wire code of the list's failed last read; absent while it succeeded. A codeless failure is the server's. */
export function readFailedReadCode(error: unknown): ApiErrorCode | undefined {
  if (error === null || error === undefined) {
    return undefined;
  }
  if (error instanceof ApiError) {
    return error.code;
  }
  return ApiErrorCodes.INTERNAL_ERROR;
}

/** GitHub when the API said GitHub did not answer; otherwise the server itself. */
export function readFailureSide(code: ApiErrorCode): FailureSide {
  if (code === ApiErrorCodes.GITHUB_UNAVAILABLE) {
    return FailureSides.GITHUB;
  }
  return FailureSides.SERVER;
}

/**
 * Why the page shows no rows, if it shows none. The repository vocabulary
 * names the rows in view whatever the filters, so an empty one means no row
 * of the view in any status; the archived total counts the viewer's
 * archived rows whatever the filters or the view. Rows behind a default
 * status filter the reviewer never touched are hidden, not filtered. The
 * held view is itself one changed filter, so with no other set nothing in
 * the view is held.
 */
export function readInboxEmptiness(
  page: Pick<InboxPage, "total" | "repositories" | "archivedTotal">,
  changedCount: number,
  archived: InboxArchivedFilter,
  generation?: InboxGenerationFilter,
): InboxEmptiness {
  if (page.total > 0) {
    return InboxEmptinesses.ROWS;
  }
  if (generation !== undefined) {
    return changedCount > 1
      ? InboxEmptinesses.FILTERED
      : InboxEmptinesses.HELD_ONLY;
  }
  if (archived === InboxArchivedFilters.ONLY) {
    if (page.archivedTotal === 0) {
      return InboxEmptinesses.ARCHIVED_ONLY;
    }
    // The view is itself one changed filter.
    return changedCount > 1
      ? InboxEmptinesses.FILTERED
      : InboxEmptinesses.HIDDEN_BY_DEFAULT;
  }
  if (page.repositories.length > 0) {
    return changedCount > 0
      ? InboxEmptinesses.FILTERED
      : InboxEmptinesses.HIDDEN_BY_DEFAULT;
  }
  if (page.archivedTotal > 0) {
    return InboxEmptinesses.ALL_ARCHIVED;
  }
  return InboxEmptinesses.EMPTY;
}

/**
 * Why a search shows no rows, and how many matches sit where the reviewer
 * is not looking: behind the other filters of this view first, in the other
 * view second.
 */
export function readSearchMissReason(
  page: Pick<
    InboxPage,
    "total" | "searchMatchTotal" | "archivedSearchMatchTotal"
  >,
  searchText: string,
  archived: InboxArchivedFilter,
): SearchMissReason | undefined {
  if (searchText === "" || page.total > 0) {
    return undefined;
  }
  const archivedMatches = page.archivedSearchMatchTotal;
  const inboxMatches = page.searchMatchTotal - archivedMatches;
  const archivedView = archived === InboxArchivedFilters.ONLY;
  const inView = archivedView ? archivedMatches : inboxMatches;
  const inOtherView = archivedView ? inboxMatches : archivedMatches;

  if (inView > 0) {
    return { kind: SearchMissKinds.HIDDEN_BY_FILTERS, count: inView };
  }
  if (inOtherView > 0) {
    return { kind: SearchMissKinds.IN_OTHER_VIEW, count: inOtherView };
  }
  return { kind: SearchMissKinds.NOWHERE };
}

/** One row's identity across the page: repository, number and world. */
export function readRowKey(item: InboxItem): string {
  return `${item.repoId}/${item.prNumber}/${item.source}`;
}

const CountKeys: ReadonlyMap<InboxItem["reviewState"], keyof InboxCounts> =
  new Map([
    [InboxReviewStates.NEW, "new"],
    [InboxReviewStates.IN_PROGRESS, "inProgress"],
    [InboxReviewStates.REVIEWED, "reviewed"],
    [InboxReviewStates.UPDATED, "updated"],
  ]);

const TotalSteps = { ADD: 1, SUBTRACT: -1 } as const;

/**
 * The page's totals once `rows` joined or left its view. The review counts
 * cover the unarchived rows only, so the archived view leaves them alone.
 */
function countRowsMoved(
  page: InboxPage,
  rows: readonly InboxItem[],
  archived: InboxArchivedFilter,
  step: ValueOf<typeof TotalSteps>,
): Pick<InboxPage, "total" | "heldTotal" | "counts"> {
  const counts = { ...page.counts };
  let heldTotal = page.heldTotal;
  for (const row of rows) {
    if (row.generation?.status === GenerationStatuses.HELD) {
      heldTotal += step;
    }
    const counted =
      archived === InboxArchivedFilters.HIDE &&
      row.state === PrStates.OPEN &&
      !row.draft;
    const countKey = CountKeys.get(row.reviewState);
    if (counted && countKey !== undefined) {
      counts[countKey] = Math.max(0, counts[countKey] + step);
    }
  }

  return {
    total: Math.max(0, page.total + rows.length * step),
    heldTotal: Math.max(0, heldTotal),
    counts,
  };
}

/**
 * The page without the rows that left its view. Absent when there is nothing
 * to change: it holds none of them, or it would hold no row at all, which
 * reads as an empty Inbox while the next page's rows are still on their way.
 */
export function dropPageRows(
  page: InboxPage,
  gone: readonly InboxItem[],
  archived: InboxArchivedFilter,
): InboxPage | undefined {
  const goneKeys = new Set(gone.map(readRowKey));
  const items = page.items.filter((item) => !goneKeys.has(readRowKey(item)));
  const dropped = page.items.filter((item) => goneKeys.has(readRowKey(item)));
  if (dropped.length === 0 || items.length === 0) {
    return undefined;
  }

  return {
    ...page,
    ...countRowsMoved(page, dropped, archived, TotalSteps.SUBTRACT),
    items,
  };
}

/**
 * The page with the rows an Undo brought back, each after the row it followed
 * in `before`, the page's order when they left. Absent when none of them left
 * this page, or when it already shows one: it was read since, or never let
 * them go.
 */
export function restorePageRows(
  page: InboxPage,
  restored: readonly InboxItem[],
  before: readonly InboxItem[],
): InboxPage | undefined {
  const restoredKeys = new Set(restored.map(readRowKey));
  const isRestored = (item: InboxItem): boolean =>
    restoredKeys.has(readRowKey(item));
  if (page.items.some(isRestored) || !before.some(isRestored)) {
    return undefined;
  }

  const items = [...page.items];
  let insertAt = 0;
  for (const row of before) {
    const rowKey = readRowKey(row);
    if (isRestored(row)) {
      items.splice(insertAt, 0, row);
      insertAt += 1;
      continue;
    }
    const shownAt = items.findIndex((item) => readRowKey(item) === rowKey);
    if (shownAt >= 0) {
      insertAt = shownAt + 1;
    }
  }

  return {
    ...page,
    ...countRowsMoved(
      page,
      restored,
      InboxArchivedFilters.HIDE,
      TotalSteps.ADD,
    ),
    items: items.slice(0, page.pageSize),
  };
}

/**
 * Run `work` over every item with at most `limit` in flight, answering the
 * outcomes in the items' order. A rejection is the caller's to turn into an
 * outcome; one here would drop the whole batch.
 */
export async function runWithConcurrency<Item, Outcome>(
  items: readonly Item[],
  limit: number,
  work: (item: Item) => Promise<Outcome>,
): Promise<Outcome[]> {
  const outcomes: Outcome[] = [];
  let next = 0;

  async function drain(): Promise<void> {
    while (next < items.length) {
      const index = next;
      next += 1;
      const item = items[index];
      if (item === undefined) {
        continue;
      }
      outcomes[index] = await work(item);
    }
  }

  const lanes = Array.from({ length: Math.min(limit, items.length) }, () =>
    drain(),
  );
  await Promise.all(lanes);
  return outcomes;
}
