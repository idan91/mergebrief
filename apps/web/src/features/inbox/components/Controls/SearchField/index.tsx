import { InboxQueryBounds } from "contract";
import { useId, type RefObject } from "react";
import { useTranslation } from "react-i18next";

import { SearchInput } from "@web/components/SearchInput";
import type { SearchTextOverride } from "../../../types";
import { FilterStates, type FilterState } from "../types";
import { SEARCH_FOCUS_KEY } from "./consts";
import styles from "./SearchField.module.scss";
import { useSearchFieldFacade } from "./useSearchFieldFacade";

export interface SearchFieldProps {
  /** The search text the URL holds; empty when the reviewer is not searching. */
  value: string;
  /** Rows the list holds for that text, across every page. */
  resultCount: number;
  /** The text a Clear, a Back or a link put in place; the field takes it even while its own search is still loading. */
  override: SearchTextOverride;
  onSearch: (text: string) => void;
  /** The reviewer typed past a write whose list is still loading; stop waiting for it. */
  onDropPendingSearch: () => void;
  /** The input, for a caller that hands focus to it. */
  fieldRef?: RefObject<HTMLInputElement | null> | undefined;
}

/**
 * The search text as one of the filters: the trigger's height, corner and
 * type, the accent once it narrows the list. A slash hint at rest gives way
 * to a clear button; the result count is spoken, never drawn here.
 */
export function SearchField({
  value,
  resultCount,
  override,
  onSearch,
  onDropPendingSearch,
  fieldRef,
}: SearchFieldProps) {
  const { t } = useTranslation();
  const actions = { onSearch, onDropPendingSearch };
  const facade = useSearchFieldFacade(value, override, actions, fieldRef);
  const fieldId = useId();
  const searching = value !== "";
  const state: FilterState = searching
    ? FilterStates.CHANGED
    : FilterStates.DEFAULT;
  const announcement = searching
    ? t("home.search.results", { count: resultCount, text: value })
    : null;

  return (
    <search>
      <label className={styles["field"]} data-state={state} htmlFor={fieldId}>
        <SearchInput
          clearLabel={t("home.search.clear")}
          focusKey={SEARCH_FOCUS_KEY}
          id={fieldId}
          inputRef={facade.inputRef}
          label={t("home.search.ariaLabel")}
          maxLength={InboxQueryBounds.MAX_SEARCH_TEXT_LENGTH}
          placeholder={t("home.search.placeholder")}
          value={facade.text}
          onChange={facade.change}
          onClear={facade.clear}
          onCompositionEnd={facade.endComposing}
          onCompositionStart={facade.startComposing}
          onKeyDown={facade.pressKey}
        />
      </label>
      <span aria-live="polite" className="sr-only" role="status">
        {announcement}
      </span>
    </search>
  );
}
