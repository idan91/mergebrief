import type { QueryKey } from "@tanstack/react-query";
import type { ComponentType, MouseEvent } from "react";
import { useTranslation } from "react-i18next";

import { SearchInput } from "../../SearchInput";
import type { DropdownSearchRowProps, FetchDropdownSearchPage } from "../types";
import { SearchList } from "./List";
import styles from "./Search.module.scss";
import { SearchStatus } from "./Status";
import { useSearchFacade } from "./useSearchFacade";

export interface DropdownSearchProps<Row> {
  /** The field's accessible name, and its list's. */
  label: string;
  placeholder: string;
  /**
   * Names the source in the query cache, so two sources never share pages.
   * Loaded pages stay as they are until the caller says the source changed:
   * invalidating or resetting the queries under this key reads them again.
   */
  sourceKey: QueryKey;
  /** One page of the rows that match the text, best match first. */
  fetchPage: FetchDropdownSearchPage<Row>;
  /** The value a row is chosen by; unique in the source. */
  getValue: (row: Row) => string;
  /**
   * What a row shows: one line, cut short where it runs out of room. A stable
   * component: one declared inline is a new type each render and remounts
   * every row.
   */
  Label: ComponentType<DropdownSearchRowProps<Row>>;
  /** A mark before the label. A stable component, as `Label` is. */
  Glyph?: ComponentType<DropdownSearchRowProps<Row>> | undefined;
  /** The group a row sits under, read only while the field is empty. */
  getGroup?: ((row: Row) => string | undefined) | undefined;
  /** How long the typed text may be. */
  maxLength?: number | undefined;
}

/** A press anywhere under the field must not take focus out of it. */
function keepFocusInField(event: MouseEvent): void {
  event.preventDefault();
}

/**
 * A search field over the Dropdown's rows, for a list too long to hand over
 * whole. Rendered inside `Dropdown.Content` in place of items: it asks its
 * source for the rows that match the typed text, a pause after the last
 * keystroke, and for the next page as the list scrolls toward its end. Focus
 * stays in the field; the arrows move an active row, Enter chooses it.
 * `DROPDOWN_SEARCH_PAGE_SIZE` is the page a source should answer with.
 */
export function DropdownSearch<Row>({
  label,
  placeholder,
  sourceKey,
  fetchPage,
  getValue,
  Label,
  Glyph,
  getGroup,
  maxLength,
}: DropdownSearchProps<Row>) {
  const { t } = useTranslation();
  const source = { sourceKey, fetchPage, getValue, getGroup };
  const facade = useSearchFacade(source);
  const list = { id: facade.listId, activeRowId: facade.activeRowId };
  const announcement = facade.message ?? null;

  return (
    <div className={styles["search"]} data-dropdown-search="">
      <label className={styles["field"]} htmlFor={facade.inputId}>
        <SearchInput
          clearLabel={t("shell.dropdownSearch.clear")}
          id={facade.inputId}
          inputRef={facade.inputRef}
          label={label}
          list={list}
          maxLength={maxLength}
          placeholder={placeholder}
          value={facade.text}
          onChange={facade.changeText}
          onClear={facade.clearText}
          onKeyDown={facade.pressKey}
        />
      </label>
      <div
        className={styles["viewport"]}
        ref={facade.viewportRef}
        role="presentation"
        onPointerDown={facade.noteListMove}
        onMouseDown={keepFocusInField}
        onScroll={facade.trackListScroll}
        onWheel={facade.noteListMove}
      >
        <SearchList
          activeIndex={facade.activeIndex}
          busy={facade.busy}
          entries={facade.entries}
          getRowId={facade.getRowId}
          Glyph={Glyph}
          id={facade.listId}
          label={label}
          Label={Label}
          measureRow={facade.measureRow}
          optionTotal={facade.optionTotal}
          selection={facade.selection}
          totalSize={facade.totalSize}
          onChooseRow={facade.chooseRow}
          onPointAtRow={facade.pointAtRow}
        />
        <SearchStatus
          endRef={facade.endRef}
          message={facade.message}
          status={facade.status}
          onRetry={facade.retry}
        />
      </div>
      <span aria-live="polite" className="sr-only" role="status">
        {announcement}
      </span>
    </div>
  );
}
