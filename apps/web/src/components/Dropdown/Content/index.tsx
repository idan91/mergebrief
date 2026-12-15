import { FloatingList } from "@floating-ui/react";
import clsx from "clsx";
import type { ReactNode } from "react";

import { PopoverContent } from "../../Popover/Content";
import { useDropdownContext } from "../context";
import { DropdownSheet } from "../Sheet";
import styles from "./Content.module.scss";

export interface DropdownPanelProps {
  /** A listbox's accessible name. A menu is named by its trigger, so its callers pass none. */
  label?: string | undefined;
  className?: string | undefined;
  sheet?: false | undefined;
  sheetActions?: ReactNode;
  children: ReactNode;
}

export interface DropdownSheetContentProps {
  /** Names the sheet and its listbox. */
  label: string;
  className?: string | undefined;
  /** Rises on a BottomSheet, for a list too long to float on a phone. */
  sheet: true;
  sheetActions?: ReactNode;
  children: ReactNode;
}

export type DropdownContentProps =
  | DropdownPanelProps
  | DropdownSheetContentProps;

/**
 * The panel: Popover's, wearing the list chrome, its rows registered for
 * navigation. Around a search part it lays out the field over a list that
 * scrolls on its own.
 */
export function DropdownContent({
  label,
  className,
  sheet,
  sheetActions,
  children,
}: DropdownContentProps) {
  const dropdown = useDropdownContext();
  const searchable = dropdown.search?.present === true;
  const rows = (
    <FloatingList
      elementsRef={dropdown.elementsRef}
      labelsRef={dropdown.labelsRef}
    >
      {children}
    </FloatingList>
  );

  if (sheet) {
    return (
      <DropdownSheet
        actions={sheetActions}
        className={className}
        label={label}
        searchable={searchable}
      >
        {rows}
      </DropdownSheet>
    );
  }
  return (
    <PopoverContent className={clsx(styles["panel"], className)} label={label}>
      {rows}
    </PopoverContent>
  );
}
