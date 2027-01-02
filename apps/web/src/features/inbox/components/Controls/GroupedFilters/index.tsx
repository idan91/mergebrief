import type { ReactNode } from "react";

import { Dropdown, type DropdownProps } from "@web/components/Dropdown";
import { FilterRows } from "../FilterRows";
import filterStyles from "../trigger.module.scss";
import type { FilterState, FilterView } from "../types";
import { deriveCollapsedSelection } from "../utils";

export interface GroupedFiltersProps {
  filters: readonly FilterView[];
  label: string;
  state: FilterState;
  sheet?: boolean;
  sheetActions?: ReactNode;
  placement?: DropdownProps["placement"];
  children: ReactNode;
}

export function GroupedFilters({
  filters,
  label,
  state,
  sheet,
  sheetActions,
  placement,
  children,
}: GroupedFiltersProps) {
  const selection = deriveCollapsedSelection(filters);

  return (
    <Dropdown
      multiple
      placement={placement}
      value={selection.value}
      onValueChange={selection.onValueChange}
    >
      <Dropdown.Trigger>
        {/* oxlint-disable-next-line house/no-raw-button -- the filter names itself by its content; no shared primitive has that shape */}
        <button
          className={filterStyles["filter"]}
          data-state={state}
          type="button"
        >
          {children}
        </button>
      </Dropdown.Trigger>
      <Dropdown.Content label={label} sheet={sheet} sheetActions={sheetActions}>
        {filters.map((filter) => (
          <Dropdown.Group key={filter.id} label={filter.name}>
            <FilterRows filter={filter} scoped />
          </Dropdown.Group>
        ))}
      </Dropdown.Content>
    </Dropdown>
  );
}
