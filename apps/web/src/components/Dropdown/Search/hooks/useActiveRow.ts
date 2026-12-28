import { useState } from "react";

import { SearchRowKinds, type SearchListRow } from "../types";
import { findOpenOptionIndex } from "../utils";

/** The row the reader moved to, tagged with the text its list answered. */
interface RowCursor {
  readonly text: string;
  readonly index: number;
}

const NO_VALUES: readonly string[] = [];

export interface ActiveRow {
  readonly index: number | undefined;
  readonly moveTo: (next: number | undefined) => void;
}

/**
 * The row the arrows are on. A list for new text starts on its first row,
 * the best match; an empty field's list starts on the chosen row when that
 * is loaded. The reader's own move holds only for the list it was made in.
 */
export function useActiveRow<Row>(
  rows: readonly SearchListRow<Row>[],
  shownText: string | undefined,
  chosenValues: readonly string[],
): ActiveRow {
  const [cursor, setCursor] = useState<RowCursor>();
  const openValues = shownText === "" ? chosenValues : NO_VALUES;
  const openIndex = findOpenOptionIndex(rows, openValues);
  const cursorRow = cursor === undefined ? undefined : rows[cursor.index];
  const cursorHolds =
    cursor?.text === shownText && cursorRow?.kind === SearchRowKinds.OPTION;
  const index = cursorHolds ? cursor?.index : openIndex;

  function moveTo(next: number | undefined): void {
    if (next !== undefined && shownText !== undefined) {
      setCursor({ text: shownText, index: next });
    }
  }

  return { index, moveTo };
}
