import type { TFunction } from "i18next";

import {
  SearchRowKinds,
  SearchStatuses,
  type SearchListRow,
  type SearchOptionRow,
  type SearchProgress,
  type SearchResults,
  type SearchRowRun,
  type SearchStatus,
  type SearchWindowEntry,
} from "./types";

export type StepDirection = 1 | -1;

function isOptionRow<Row>(
  row: SearchListRow<Row> | undefined,
): row is SearchOptionRow<Row> {
  return row !== undefined && row.kind === SearchRowKinds.OPTION;
}

/**
 * The flat list the pages make: every row once, in the order it arrived,
 * numbered among the options. With `getGroup`, a header opens each run of
 * rows that name the same group. A value met again on a later page is
 * dropped: a source that moved between two reads would otherwise list it twice.
 */
export function buildListRows<Row>(
  pages: readonly (readonly Row[])[],
  getValue: (row: Row) => string,
  getGroup: ((row: Row) => string | undefined) | undefined,
): SearchListRow<Row>[] {
  const rows: SearchListRow<Row>[] = [];
  const seen = new Set<string>();
  let run = -1;
  let openGroup: string | undefined;

  for (const row of pages.flat()) {
    const value = getValue(row);
    if (seen.has(value)) {
      continue;
    }
    seen.add(value);

    const group = getGroup?.(row);
    const opensRun = run === -1 || group !== openGroup;
    if (opensRun) {
      run += 1;
      openGroup = group;
    }
    if (opensRun && group !== undefined) {
      rows.push({ kind: SearchRowKinds.GROUP_HEADER, group, run });
    }
    rows.push({
      kind: SearchRowKinds.OPTION,
      value,
      row,
      group,
      run,
      position: seen.size,
    });
  }
  return rows;
}

/** A row's identity among its list's rows. */
export function readRowKey<Row>(row: SearchListRow<Row>): string {
  return row.kind === SearchRowKinds.OPTION
    ? `option:${row.value}`
    : `header:${row.run}`;
}

/** The first option from one end: 1 reads from the top, -1 from the bottom. */
export function findEdgeOptionIndex<Row>(
  rows: readonly SearchListRow<Row>[],
  direction: StepDirection,
): number | undefined {
  const index =
    direction === 1
      ? rows.findIndex(isOptionRow)
      : rows.findLastIndex(isOptionRow);
  return index === -1 ? undefined : index;
}

/**
 * The option one step from `from`, over any header. Past either end, a list
 * that `wraps` carries on from the other one; a list still loading stays on
 * its end row, since its last loaded row is not its last. With no row
 * active, the step lands on the end it started from, or on the first row of
 * a list that does not wrap.
 */
export function findSteppedOptionIndex<Row>(
  rows: readonly SearchListRow<Row>[],
  from: number | undefined,
  direction: StepDirection,
  wraps: boolean,
): number | undefined {
  if (from === undefined) {
    return findEdgeOptionIndex(rows, wraps ? direction : 1);
  }
  for (let index = from + direction; index in rows; index += direction) {
    if (isOptionRow(rows[index])) {
      return index;
    }
  }
  return wraps ? findEdgeOptionIndex(rows, direction) : from;
}

/** The row the list opens on: its first chosen row that is loaded, else its first option. */
export function findOpenOptionIndex<Row>(
  rows: readonly SearchListRow<Row>[],
  chosenValues: readonly string[],
): number | undefined {
  const chosen = rows.findIndex(
    (row) => isOptionRow(row) && chosenValues.includes(row.value),
  );
  return chosen === -1 ? findEdgeOptionIndex(rows, 1) : chosen;
}

/** How many of the rows are options. */
export function countOptionRows<Row>(
  rows: readonly SearchListRow<Row>[],
): number {
  return rows.filter(isOptionRow).length;
}

/** Each mounted row beside the list row it draws. */
export function pairWindowRows<Row>(
  items: readonly Pick<SearchWindowEntry<Row>, "index" | "start">[],
  rows: readonly SearchListRow<Row>[],
): SearchWindowEntry<Row>[] {
  return items.flatMap(({ index, start }) => {
    const row = rows[index];
    return row === undefined ? [] : [{ index, start, row }];
  });
}

/**
 * The mounted rows gathered by run, so each group draws inside one element
 * that names it. A header belongs to the group it opens.
 */
export function splitIntoGroupRuns<Row>(
  entries: readonly SearchWindowEntry<Row>[],
): SearchRowRun<Row>[] {
  const runs: {
    run: number;
    group: string | undefined;
    entries: SearchWindowEntry<Row>[];
  }[] = [];

  for (const entry of entries) {
    const open = runs.at(-1);
    if (open !== undefined && open.run === entry.row.run) {
      open.entries.push(entry);
    } else {
      const { run, group } = entry.row;
      runs.push({ run, group, entries: [entry] });
    }
  }
  return runs;
}

/** Where the list stands, from what the pages hold and whether the last read failed. */
export function resolveSearchStatus(
  progress: SearchProgress,
  failed: boolean,
): SearchStatus {
  if (!progress.answered) {
    return failed ? SearchStatuses.FAILED : SearchStatuses.LOADING;
  }
  if (progress.nextPageFailed) {
    return SearchStatuses.MORE_FAILED;
  }
  if (progress.hasNextPage) {
    return SearchStatuses.MORE;
  }
  return progress.optionCount === 0
    ? SearchStatuses.EMPTY
    : SearchStatuses.COMPLETE;
}

/** What the reader is told once the rows settle. Nothing while the first page loads. */
export function describeSearchResults(
  t: TFunction,
  { status, optionCount, text }: SearchResults,
): string | undefined {
  const typed = text !== "";
  switch (status) {
    case SearchStatuses.LOADING: {
      return undefined;
    }
    case SearchStatuses.FAILED: {
      return t("shell.dropdownSearch.failed");
    }
    case SearchStatuses.MORE_FAILED: {
      return t("shell.dropdownSearch.moreFailed");
    }
    case SearchStatuses.EMPTY: {
      return typed
        ? t("shell.dropdownSearch.noMatches", { text })
        : t("shell.dropdownSearch.noResults");
    }
    case SearchStatuses.MORE:
    case SearchStatuses.COMPLETE: {
      return typed
        ? t("shell.dropdownSearch.matches", { count: optionCount, text })
        : t("shell.dropdownSearch.loaded", { count: optionCount });
    }
  }
}
