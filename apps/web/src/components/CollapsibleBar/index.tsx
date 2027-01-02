import { useId, type ComponentPropsWithoutRef, type ReactNode } from "react";
import clsx from "clsx";

import { Icon } from "../Icon";
import { IconNames, IconRotations, IconSizes } from "../Icon/types";
import styles from "./CollapsibleBar.module.scss";

export interface CollapsibleBarProps extends Omit<
  ComponentPropsWithoutRef<"section">,
  "title" | "children"
> {
  title: ReactNode;
  /** Quiet text after the title, shown open or closed. */
  summary?: ReactNode;
  open: boolean;
  onToggle: () => void;
  /** The toggle's id, for a caller that moves focus to it. */
  toggleId?: string | undefined;
  /** For a caller that scrolls to the toggle and owns its scroll margin. */
  toggleClassName?: string | undefined;
  /** The panel, rendered hidden while closed. */
  children: ReactNode;
}

/**
 * One fold row of a `BarGroup`: a full-width head whose heading is the
 * disclosure (caret, title, summary), over a panel that opens in place. The
 * group draws the surface and the hairlines between rows.
 */
export function CollapsibleBar({
  title,
  summary,
  open,
  onToggle,
  toggleId,
  toggleClassName,
  children,
  className,
  ...rest
}: CollapsibleBarProps) {
  const titleId = useId();
  const panelId = useId();
  const barClassName = clsx(styles["bar"], className);
  const barOpen = open || undefined;
  const headToggleClassName = clsx(styles["toggle"], toggleClassName);
  const caretRotation = open
    ? IconRotations.NONE
    : IconRotations.THREE_QUARTERS;

  return (
    <section
      {...rest}
      aria-labelledby={titleId}
      className={barClassName}
      data-bar-open={barOpen}
    >
      <div className={styles["head"]}>
        <h2 className={styles["heading"]}>
          {/* oxlint-disable-next-line house/no-raw-button -- the bar head is a full-width heading disclosure no shared button draws */}
          <button
            aria-controls={panelId}
            aria-expanded={open}
            className={headToggleClassName}
            id={toggleId}
            type="button"
            onClick={onToggle}
          >
            <Icon
              className={styles["caret"]}
              name={IconNames.CARET_DOWN}
              rotation={caretRotation}
              size={IconSizes.SM}
            />
            <span className={styles["title"]} id={titleId}>
              {title}
            </span>
            {summary !== undefined ? (
              <span className={styles["summary"]}>{summary}</span>
            ) : null}
          </button>
        </h2>
      </div>
      <div
        className={styles["panel"]}
        data-bar-panel=""
        hidden={!open}
        id={panelId}
      >
        {children}
      </div>
    </section>
  );
}
