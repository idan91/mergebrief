import { useTranslation } from "react-i18next";

import { Icon } from "@web/components/Icon";
import { IconNames, IconSizes } from "@web/components/Icon/types";
import { GroupedFilters } from "../GroupedFilters";
import filterStyles from "../trigger.module.scss";
import { FilterStates, type FilterState, type FilterView } from "../types";
import { describeFilterValue } from "../utils";

export interface SortMenuProps {
  sort: FilterView;
  direction: FilterView;
  compact?: boolean;
}

/**
 * The sort and the way it runs in one listbox, a group each, open across
 * choices so the direction can follow the sort. The trigger names the sort,
 * and the direction only once it runs oldest first.
 */
export function SortMenu({ sort, direction, compact = false }: SortMenuProps) {
  const { t } = useTranslation();
  const label = t("home.filters.sort");
  const sortLabel = describeFilterValue(sort) ?? "";
  // Newest first is the default and goes unsaid, so a changed direction is this one.
  const oldestFirst = t("home.filters.sortOldestFirst", { context: "inline" });
  const value = direction.changed
    ? t("home.filters.sortValueWithDirection", {
        sort: sortLabel,
        direction: oldestFirst,
      })
    : sortLabel;
  const changed = sort.changed || direction.changed;
  const state: FilterState = changed
    ? FilterStates.CHANGED
    : FilterStates.DEFAULT;
  const groups = [sort, direction];
  const showArrow = compact && direction.changed;

  return (
    <GroupedFilters
      filters={groups}
      label={label}
      placement="bottom-end"
      state={state}
    >
      <span className={filterStyles["name"]}>{label}</span>{" "}
      <span className={filterStyles["value"]}>
        {showArrow ? (
          <>
            <span aria-hidden="true">{sortLabel}</span>
            <span className="sr-only">{value}</span>
          </>
        ) : (
          value
        )}
      </span>
      <Icon
        className={filterStyles["caret"]}
        name={showArrow ? IconNames.ARROW_UP : IconNames.CARET_DOWN}
        size={IconSizes.SM}
      />
    </GroupedFilters>
  );
}
