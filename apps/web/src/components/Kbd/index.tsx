import { Children, type ReactNode } from "react";

import type { ValueOf } from "types/utils";
import styles from "./Kbd.module.scss";

export const KbdSizes = {
  SM: "sm",
  MD: "md",
} as const;

export type KbdSize = ValueOf<typeof KbdSizes>;

export interface KbdProps {
  children: ReactNode;
  /** `md` for a shortcuts list; `sm` for a key named inside a sentence. */
  size?: KbdSize;
  /** The key does nothing right now: the cap lies flat and its legend steps down an ink. */
  inactive?: boolean;
}

/**
 * @description A key cap with a physical-key face: bevelled, so a chord
 * reads as separate keys and a hint in a sentence still recedes.
 */
export function Kbd({
  children,
  size = KbdSizes.MD,
  inactive = false,
}: KbdProps) {
  return (
    <kbd
      className={styles["kbd"]}
      data-size={size}
      data-state={inactive ? "off" : undefined}
    >
      {children}
    </kbd>
  );
}

export interface KbdGroupProps {
  children: ReactNode;
}

/**
 * @description Lays chord members out as separate caps with a plus between
 * them, matching how a physical shortcut is written.
 */
export function KbdGroup({ children }: KbdGroupProps) {
  const caps = Children.toArray(children);

  return (
    <span className={styles["group"]}>
      {Children.map(caps, (cap, index) => (
        <>
          {index > 0 ? <span className={styles["join"]}>+</span> : null}
          {cap}
        </>
      ))}
    </span>
  );
}
