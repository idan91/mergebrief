import type { ComponentPropsWithRef } from "react";
import clsx from "clsx";

import styles from "./ToolbarButton.module.scss";
import { ToolbarButtonVariants, type ToolbarButtonVariant } from "./types";

export interface ToolbarButtonBaseProps {
  /** Boxed (default) carries its own edge; ghost sits on a strip that already has one. */
  variant?: ToolbarButtonVariant | undefined;
}

export type ToolbarButtonProps = ToolbarButtonBaseProps &
  Omit<ComponentPropsWithRef<"button">, "disabled">;

/**
 * The toolbar pressed/disclosure trigger skin.
 * `aria-pressed` / `aria-expanded` are call-site state riding rest-spread.
 */
export function ToolbarButton(props: ToolbarButtonProps) {
  const {
    variant = ToolbarButtonVariants.BOXED,
    className,
    type = "button",
    ...rest
  } = props;
  return (
    <button
      {...rest}
      className={clsx(styles["toolbarButton"], className)}
      data-variant={variant}
      type={type}
    />
  );
}
