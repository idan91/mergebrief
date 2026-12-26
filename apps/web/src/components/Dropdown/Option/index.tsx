import clsx from "clsx";
import type { ComponentPropsWithRef, ReactNode } from "react";

import { Icon } from "../../Icon";
import { IconNames, IconSizes } from "../../Icon/types";
import styles from "./Option.module.scss";

export interface DropdownOptionProps extends ComponentPropsWithRef<"button"> {
  selected: boolean;
  /** False where no row is ever a chosen one: no tick, and no room kept for it. */
  tickable?: boolean | undefined;
  /** A mark before the label, such as a review mark beside its name. */
  glyph?: ReactNode;
  /** The arrows are on this row while focus stays in a search field. */
  active?: boolean | undefined;
  /** The label keeps to one line, cut short where its room ends. */
  singleLine?: boolean | undefined;
}

/**
 * What one option draws: the tick while chosen, an optional glyph, the
 * label. Its owner decides how the row is reached and what a press does.
 */
export function DropdownOption({
  selected,
  tickable = true,
  glyph,
  active,
  singleLine,
  className,
  children,
  ...rest
}: DropdownOptionProps) {
  return (
    <button
      {...rest}
      aria-selected={selected}
      className={clsx(styles["option"], className)}
      data-active={active ? "" : undefined}
      data-single-line={singleLine ? "" : undefined}
      role="option"
      type="button"
    >
      {tickable ? (
        <span aria-hidden="true" className={styles["check"]}>
          {selected ? (
            <Icon name={IconNames.CHECK} size={IconSizes.MD} />
          ) : null}
        </span>
      ) : null}
      {glyph === undefined ? null : (
        <span className={styles["glyph"]}>{glyph}</span>
      )}
      <span className={styles["label"]}>{children}</span>
    </button>
  );
}
