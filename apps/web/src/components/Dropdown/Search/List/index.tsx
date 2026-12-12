import type { ComponentType } from "react";

import type { DropdownSearchRowProps, DropdownSelection } from "../../types";
import type { SearchRowShared, SearchWindowEntry } from "../types";
import { splitIntoGroupRuns } from "../utils";
import styles from "./List.module.scss";
import { SearchRun } from "./Run";

/** `aria-setsize` for a list whose length is not known yet. */
const UNKNOWN_SET_SIZE = -1;

export interface SearchListProps<Row> {
  id: string;
  label: string;
  /** The rows are on their way, or answer text the reader has typed past. */
  busy: boolean;
  /** The mounted rows. */
  entries: readonly SearchWindowEntry<Row>[];
  /** The height of every row, mounted or not. */
  totalSize: number;
  activeIndex: number | undefined;
  /** How many options the list holds, once its last page is loaded. */
  optionTotal: number | undefined;
  selection: DropdownSelection;
  Label: ComponentType<DropdownSearchRowProps<Row>>;
  Glyph: ComponentType<DropdownSearchRowProps<Row>> | undefined;
  getRowId: (index: number) => string;
  measureRow: (node: Element | null) => void;
  onPointAtRow: (index: number) => void;
  onChooseRow: (index: number) => void;
}

/**
 * The listbox: as tall as all its rows, holding only the mounted ones, each
 * placed where it belongs. It owns options and groups alone, so what the
 * list says about loading sits beside it, not inside.
 */
export function SearchList<Row>({
  id,
  label,
  busy,
  entries,
  totalSize,
  activeIndex,
  optionTotal,
  selection,
  Label,
  Glyph,
  getRowId,
  measureRow,
  onPointAtRow,
  onChooseRow,
}: SearchListProps<Row>) {
  const runs = splitIntoGroupRuns(entries);
  const shared: SearchRowShared<Row> = {
    activeIndex,
    selection,
    setSize: optionTotal ?? UNKNOWN_SET_SIZE,
    Label,
    Glyph,
    getRowId,
    measureRow,
    onPointAtRow,
    onChooseRow,
  };
  const style = { blockSize: totalSize };
  const takesMany = selection.multiple ? true : undefined;

  return (
    <div
      aria-busy={busy ? true : undefined}
      aria-label={label}
      aria-multiselectable={takesMany}
      className={styles["list"]}
      data-state={busy ? "busy" : undefined}
      id={id}
      role="listbox"
      style={style}
    >
      {runs.map((run) => (
        <SearchRun key={run.run} run={run} shared={shared} />
      ))}
    </div>
  );
}
