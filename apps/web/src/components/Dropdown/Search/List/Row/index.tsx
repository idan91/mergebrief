import type { MouseEvent, PointerEvent } from "react";

import { DropdownOption } from "../../../Option";
import { isValueSelected } from "../../../utils";
import {
  SearchRowKinds,
  type SearchRowShared,
  type SearchWindowEntry,
} from "../../types";
import styles from "./Row.module.scss";

export interface SearchRowProps<Row> {
  entry: SearchWindowEntry<Row>;
  shared: SearchRowShared<Row>;
}

/** A press on a row must not take focus out of the field. */
function keepFocusInField(event: MouseEvent): void {
  event.preventDefault();
}

/**
 * One mounted row at its place in the list: an option, or the header that
 * opens a group. The header is drawn only: its group's element says the name.
 */
export function SearchRow<Row>({ entry, shared }: SearchRowProps<Row>) {
  const { index, start, row } = entry;
  const { Label, Glyph } = shared;
  const style = { transform: `translateY(${start}px)` };

  if (row.kind === SearchRowKinds.GROUP_HEADER) {
    return (
      <div
        aria-hidden="true"
        className={styles["header"]}
        data-divided={index > 0 ? "" : undefined}
        data-index={index}
        ref={shared.measureRow}
        style={style}
      >
        <span className={styles["headerLabel"]}>{row.group}</span>
      </div>
    );
  }

  const active = shared.activeIndex === index;
  const selected = isValueSelected(shared.selection, row.value);
  const glyph = Glyph === undefined ? undefined : <Glyph row={row.row} />;

  // A finger moving over the rows is scrolling them, not pointing at one.
  function pointAtRow(event: PointerEvent): void {
    if (event.pointerType !== "touch" && !active) {
      shared.onPointAtRow(index);
    }
  }

  return (
    <DropdownOption
      active={active}
      aria-posinset={row.position}
      aria-setsize={shared.setSize}
      className={styles["option"]}
      data-index={index}
      glyph={glyph}
      id={shared.getRowId(index)}
      ref={shared.measureRow}
      selected={selected}
      singleLine
      style={style}
      tabIndex={-1}
      onClick={() => shared.onChooseRow(index)}
      onMouseDown={keepFocusInField}
      onPointerMove={pointAtRow}
    >
      <Label row={row.row} />
    </DropdownOption>
  );
}
