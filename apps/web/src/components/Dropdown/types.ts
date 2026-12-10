import type { ValueOf } from "types/utils";

/** The ARIA pattern a list on the Dropdown internals announces as. */
export const DropdownRoles = {
  LISTBOX: "listbox",
  MENU: "menu",
} as const;
export type DropdownRole = ValueOf<typeof DropdownRoles>;

export interface DropdownSingleSelection {
  readonly multiple?: false | undefined;
  readonly value: string | undefined;
  readonly onValueChange: (value: string) => void;
}

export interface DropdownMultipleSelection {
  readonly multiple: true;
  readonly value: readonly string[];
  readonly onValueChange: (values: string[]) => void;
}

/** One value that closes on choice, or any number that keeps the panel open. */
export type DropdownSelection =
  | DropdownSingleSelection
  | DropdownMultipleSelection;

/** What the search part asks its source for: one page of the rows that match. */
export interface DropdownSearchRequest {
  /** The typed text, trimmed. Empty asks for the list as it opens. */
  readonly text: string;
  /** Where this page starts: the page before's `nextCursor`. Absent on page one. */
  readonly cursor: string | undefined;
  /** Aborted once the reader types past this request or the list closes. */
  readonly signal: AbortSignal;
}

export interface DropdownSearchPage<Row> {
  /** Best match first. */
  readonly rows: readonly Row[];
  /** Absent on the last page. */
  readonly nextCursor?: string | undefined;
}

export type FetchDropdownSearchPage<Row> = (
  request: DropdownSearchRequest,
) => Promise<DropdownSearchPage<Row>>;

/** What a search row's label and glyph are handed. */
export interface DropdownSearchRowProps<Row> {
  readonly row: Row;
}
