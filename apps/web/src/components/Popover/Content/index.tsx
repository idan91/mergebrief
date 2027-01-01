import { FloatingFocusManager, FloatingPortal } from "@floating-ui/react";
import clsx from "clsx";
import type { AriaRole, ReactNode } from "react";

import { FOCUS_ORDER_BY_TARGET, INITIAL_FOCUS_BY_TARGET } from "../consts";
import { usePopoverContext } from "../context";
import { PopoverFocusTargets } from "../types";
import styles from "./Content.module.scss";
import { SheetBackdrop } from "./SheetBackdrop";

export interface PopoverContentProps {
  /** The panel's accessible name, where its role wants one. */
  label?: string | undefined;
  role?: AriaRole | undefined;
  className?: string | undefined;
  /** Written as `data-variant` on the panel, for the consumer's module to style. */
  variant?: string | undefined;
  /** Rises from the bottom edge over a scrim instead of floating by the trigger. */
  sheet?: boolean | undefined;
  children: ReactNode;
}

/**
 * The panel: positioned, focus-managed, portalled unless the root says
 * otherwise. A closing panel is inert for its exit, so neither a click nor a
 * Tab reaches a row that is leaving.
 */
export function PopoverContent({
  label,
  role,
  className,
  variant,
  sheet = false,
  children,
}: PopoverContentProps) {
  const popover = usePopoverContext();
  if (!popover.transition.isMounted) {
    return null;
  }

  const initialFocus =
    popover.focusOnOpen === PopoverFocusTargets.PANEL
      ? popover.context.refs.floating
      : INITIAL_FOCUS_BY_TARGET[popover.focusOnOpen];
  const order = FOCUS_ORDER_BY_TARGET[popover.focusOnOpen];
  const {
    opacity,
    transitionProperty,
    transitionDuration,
    transitionTimingFunction,
  } = popover.transition.styles;
  // A sheet fades and never scales: its stylesheet owns its transform.
  const style = sheet
    ? {
        opacity,
        transitionProperty,
        transitionDuration,
        transitionTimingFunction,
      }
    : {
        ...popover.floatingStyles,
        ...popover.transition.styles,
        transformOrigin: popover.transformOrigin,
      };
  // A menu or a listbox brings its own role, which an undefined one would erase.
  const roleProps = role === undefined ? undefined : { role };
  const panel = (
    <>
      {sheet ? (
        <SheetBackdrop close={popover.close} scrimRef={popover.scrimRef} />
      ) : null}
      <FloatingFocusManager
        context={popover.context}
        initialFocus={initialFocus}
        modal={false}
        order={order}
        returnFocus={false}
      >
        <div
          {...popover.getFloatingProps(roleProps)}
          aria-label={label}
          className={clsx(styles["content"], className)}
          data-sheet={sheet ? "" : undefined}
          data-variant={variant}
          id={popover.panelId}
          inert={!popover.open || undefined}
          ref={popover.setFloating}
          style={style}
          tabIndex={-1}
        >
          {children}
        </div>
      </FloatingFocusManager>
    </>
  );

  if (!popover.portal) {
    return panel;
  }
  return <FloatingPortal>{panel}</FloatingPortal>;
}
