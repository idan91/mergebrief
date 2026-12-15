import clsx from "clsx";
import { useLayoutEffect, useRef, type ReactNode } from "react";

import { useMobileWidth } from "@web/hooks/useMobileViewport";
import { useTabsContext } from "../context";
import { TabsVariants } from "../types";
import { deriveTabId, resolveRevealDistance } from "../utils";
import styles from "./List.module.scss";

export interface TabsListProps {
  label: string;
  children: ReactNode;
  className?: string | undefined;
}

/** The row of tabs; a row that scrolls sideways keeps the selected tab wholly in view, whatever selected it. */
export function TabsList({ label, children, className }: TabsListProps) {
  const { variant, value, baseId } = useTabsContext();
  const mobileWidth = useMobileWidth();
  const listRef = useRef<HTMLDivElement>(null);
  const railStands = variant === TabsVariants.RAIL && !mobileWidth;
  const orientation = railStands ? "vertical" : "horizontal";
  const selectedTabId = deriveTabId(baseId, value);

  useLayoutEffect(() => {
    const list = listRef.current;
    const tab = document.getElementById(selectedTabId);
    if (list === null || tab === null) {
      return;
    }

    const listBox = list.getBoundingClientRect();
    const tabBox = tab.getBoundingClientRect();
    const distance = resolveRevealDistance(
      { start: listBox.left, end: listBox.right },
      { start: tabBox.left, end: tabBox.right },
    );
    if (distance !== 0) {
      list.scrollBy({ left: distance });
    }
  }, [selectedTabId]);

  return (
    <div
      ref={listRef}
      aria-label={label}
      aria-orientation={orientation}
      className={clsx(styles["list"], className)}
      data-variant={variant}
      role="tablist"
    >
      {children}
    </div>
  );
}
