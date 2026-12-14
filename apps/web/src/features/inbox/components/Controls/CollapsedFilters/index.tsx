import { useTranslation } from "react-i18next";

import { Button, ButtonVariants } from "@web/components/Button";
import styles from "./CollapsedFilters.module.scss";
import { Icon } from "@web/components/Icon";
import { IconNames, IconSizes } from "@web/components/Icon/types";
import { GroupedFilters } from "../GroupedFilters";
import filterStyles from "../trigger.module.scss";
import { FilterStates, type FilterState, type FilterView } from "../types";

export interface CollapsedFiltersProps {
  filters: readonly FilterView[];
  changedCount: number;
  onClear?: (() => void) | undefined;
}

/** Under 760px every filter sits in one listbox on a bottom sheet, grouped under its name; it stays open across choices. */
export function CollapsedFilters({
  filters,
  changedCount,
  onClear,
}: CollapsedFiltersProps) {
  const { t } = useTranslation();
  const state: FilterState =
    changedCount > 0 ? FilterStates.CHANGED : FilterStates.DEFAULT;
  const label = t("home.filters.filters");

  const actions = (
    <div className={styles["actions"]}>
      <Button
        variant={ButtonVariants.QUIET}
        disabled={!onClear}
        onClick={onClear}
      >
        {t("home.filters.clear")}
      </Button>
    </div>
  );

  return (
    <GroupedFilters
      sheetActions={actions}
      filters={filters}
      label={label}
      sheet
      state={state}
    >
      <Icon
        className={filterStyles["caret"]}
        name={IconNames.SLIDERS_HORIZONTAL}
        size={IconSizes.MD}
      />
      <span className={filterStyles["name"]}>{label}</span>
      {changedCount === 0 ? null : (
        <>
          {" "}
          <span className={filterStyles["value"]}>
            <span aria-hidden="true">{changedCount}</span>
            <span className="sr-only">
              {t("home.filters.changed", { count: changedCount })}
            </span>
          </span>
        </>
      )}
    </GroupedFilters>
  );
}
