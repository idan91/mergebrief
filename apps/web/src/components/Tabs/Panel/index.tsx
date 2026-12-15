import clsx from "clsx";
import type { ReactNode } from "react";

import { useTabsContext } from "../context";
import { derivePanelId, deriveTabId } from "../utils";
import styles from "./Panel.module.scss";

export interface TabsPanelProps {
  value: string;
  children: ReactNode;
  className?: string | undefined;
  /** A panel of text alone is its own tab stop, so a keyboard can reach and scroll it. */
  focusable?: boolean;
  /** A picker replaces the tab list at narrow widths without unmounting the panel. */
  regionLabel?: string | undefined;
}

export function TabsPanel({
  value,
  children,
  className,
  focusable,
  regionLabel,
}: TabsPanelProps) {
  const { value: selectedValue, baseId } = useTabsContext();

  return (
    <div
      aria-label={regionLabel}
      aria-labelledby={
        regionLabel === undefined ? deriveTabId(baseId, value) : undefined
      }
      className={clsx(styles["panel"], className)}
      hidden={value !== selectedValue}
      id={derivePanelId(baseId, value)}
      role={regionLabel === undefined ? "tabpanel" : "region"}
      tabIndex={focusable ? 0 : undefined}
    >
      {children}
    </div>
  );
}
