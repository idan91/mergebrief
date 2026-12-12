import type { ComponentType } from "react";
import type { ValueOf } from "types/utils";

import type {
  DropdownSearchPage,
  DropdownSearchRowProps,
  DropdownSelection,
} from "../types";

/** One answered page, tagged with the text it answers. */
export interface AnsweredSearchPage<Row> extends DropdownSearchPage<Row> {
  readonly text: string;
}

export const SearchRowKinds = {
  OPTION: "option",
  GROUP_HEADER: "group-header",
} as const;

interface SearchRowPlace {
  /** The group the row sits under. Absent while its neighbours have none. */
  readonly group: string | undefined;
  /** Which run of same-group neighbours it belongs to, counted from 0. */
  readonly run: number;
}

export interface SearchOptionRow<Row> extends SearchRowPlace {
  readonly kind: typeof SearchRowKinds.OPTION;
  readonly value: string;
  readonly row: Row;
  /** Its place among the options, from 1. */
  readonly position: number;
}

export interface SearchGroupHeaderRow extends SearchRowPlace {
  readonly kind: typeof SearchRowKinds.GROUP_HEADER;
  readonly group: string;
}

/** One row of the flat list: an option, or the header that opens a group. */
export type SearchListRow<Row> = SearchOptionRow<Row> | SearchGroupHeaderRow;

/** A mounted row: where it sits in the list and how far down it is drawn. */
export interface SearchWindowEntry<Row> {
  readonly index: number;
  readonly start: number;
  readonly row: SearchListRow<Row>;
}

/** The mounted rows of one run: a group's, or a stretch under no group. */
export interface SearchRowRun<Row> {
  readonly run: number;
  readonly group: string | undefined;
  readonly entries: readonly SearchWindowEntry<Row>[];
}

/** What every mounted row reads from its list. */
export interface SearchRowShared<Row> {
  readonly activeIndex: number | undefined;
  readonly selection: DropdownSelection;
  /** How many options the list holds; -1 while more pages may follow. */
  readonly setSize: number;
  readonly Label: ComponentType<DropdownSearchRowProps<Row>>;
  readonly Glyph: ComponentType<DropdownSearchRowProps<Row>> | undefined;
  readonly getRowId: (index: number) => string;
  readonly measureRow: (node: Element | null) => void;
  readonly onPointAtRow: (index: number) => void;
  readonly onChooseRow: (index: number) => void;
}

/** Where the list stands with its source. */
export const SearchStatuses = {
  /** No rows yet: the first page is on its way. */
  LOADING: "loading",
  /** The first page did not answer. */
  FAILED: "failed",
  /** The source answered with no rows. */
  EMPTY: "empty",
  /** Rows, and a next page to ask for. */
  MORE: "more",
  /** Rows, and a next page that did not answer. */
  MORE_FAILED: "more-failed",
  /** Every row is loaded. */
  COMPLETE: "complete",
} as const;
export type SearchStatus = ValueOf<typeof SearchStatuses>;

/** What the query says about the pages so far. */
export interface SearchProgress {
  readonly answered: boolean;
  readonly optionCount: number;
  readonly hasNextPage: boolean;
  readonly nextPageFailed: boolean;
}

/** What the reader is told about the rows on screen. */
export interface SearchResults {
  readonly status: SearchStatus;
  readonly optionCount: number;
  /** The text the rows answer. */
  readonly text: string;
}
