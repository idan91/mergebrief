import type { RefObject } from "react";
import { useTranslation } from "react-i18next";

import { Button } from "@web/components/Button";
import { Icon } from "@web/components/Icon";
import { IconNames } from "@web/components/Icon/types";
import { useHydrated } from "@web/hooks/useHydrated";
import { useMobileWidth } from "@web/hooks/useMobileViewport";
import { useNarrowViewport } from "@web/hooks/useNarrowViewport";
import type { SearchTextOverride } from "../../types";
import { UrlBox } from "../UrlBox";
import { CollapsedFilters } from "./CollapsedFilters";
import styles from "./Controls.module.scss";
import { Filter } from "./Filter";
import { HeldView } from "./HeldView";
import { MoreFilters } from "./MoreFilters";
import { SortMenu } from "./SortMenu";
import { SearchField } from "./SearchField";
import { HeldViewOptions, type FilterView, type HeldViewChoice } from "./types";

export interface ControlsProps {
  canGenerate?: boolean;
  filters: readonly FilterView[];
  sort: FilterView;
  direction: FilterView;
  /** Folded or mixed; the control is named View. */
  layout: FilterView;
  changedCount: number;
  /** All rows or only the held ones; it sits outside the collapsed sheet. */
  heldView: HeldViewChoice;
  /** The search text the URL holds; empty when the reviewer is not searching. */
  searchText: string;
  /** Rows the list holds for the current filters and search text. */
  total: number;
  /** The text a Clear, a Back or a link put in place, for the search field. */
  searchTextOverride: SearchTextOverride;
  onSearch: (text: string) => void;
  /** The reviewer typed past a search whose list is still loading. */
  onDropPendingSearch: () => void;
  /** The search input, for a caller that hands focus to it. */
  searchFieldRef?: RefObject<HTMLInputElement | null>;
  onClear: () => void;
}

export function Controls({
  canGenerate = false,
  filters,
  sort,
  direction,
  layout,
  changedCount,
  heldView,
  searchText,
  total,
  searchTextOverride,
  onSearch,
  onDropPendingSearch,
  searchFieldRef,
  onClear,
}: ControlsProps) {
  const { t } = useTranslation();
  const narrow = useNarrowViewport();
  const hydrated = useHydrated();
  const collapsedRendered = narrow || !hydrated;
  const hydrating = hydrated ? undefined : true;
  const compactSort = useMobileWidth();
  const shownFilters = filters.filter((filter) => filter.underMore !== true);
  const moreFilters = filters.filter((filter) => filter.underMore === true);
  // The search field and the Held view sit outside the collapsed sheet.
  const searching = searchText === "" ? 0 : 1;
  const heldOnly = heldView.value === HeldViewOptions.HELD ? 1 : 0;
  const collapsedCount = changedCount - searching - heldOnly;
  const clearCollapsed = collapsedCount === 0 ? undefined : onClear;

  const newBrief = canGenerate ? (
    <div className={styles["newBrief"]}>
      <UrlBox toolbar />
    </div>
  ) : null;

  return (
    <div
      aria-label={t("home.filters.ariaLabelControls")}
      className={styles["controls"]}
      data-hydrating={hydrating}
      role="group"
    >
      <div className={styles["search"]}>
        <SearchField
          fieldRef={searchFieldRef}
          override={searchTextOverride}
          resultCount={total}
          value={searchText}
          onDropPendingSearch={onDropPendingSearch}
          onSearch={onSearch}
        />
      </div>
      <HeldView heldView={heldView} />
      {collapsedRendered ? (
        <div className={styles["collapsed"]}>
          <CollapsedFilters
            changedCount={collapsedCount}
            filters={filters}
            onClear={clearCollapsed}
          />
        </div>
      ) : null}
      <div className={styles["end"]}>
        <Filter filter={layout} placement="bottom-end" />
        <SortMenu compact={compactSort} direction={direction} sort={sort} />
        {newBrief}
      </div>
      {!narrow ? (
        <div className={styles["filters"]}>
          {shownFilters.map((filter) => (
            <Filter filter={filter} key={filter.id} />
          ))}
          <MoreFilters filters={moreFilters} />
          {collapsedCount > 0 ? (
            <Button
              size="sm"
              variant="quiet"
              className={styles["clear"]}
              onClick={() => {
                searchFieldRef?.current?.focus({ preventScroll: true });
                onClear();
              }}
            >
              <Icon name={IconNames.X} />
              {t("home.filters.clear")}
            </Button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
