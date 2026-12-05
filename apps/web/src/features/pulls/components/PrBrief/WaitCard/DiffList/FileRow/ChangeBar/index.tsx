import type { CSSProperties } from "react";

import { measureChangeShare } from "./utils";
import styles from "./ChangeBar.module.scss";

export interface ChangeBarProps {
  added: number;
  removed: number;
  /** The most lines one file in the same list changes: the bar that fills the track. */
  largestChange: number;
}

interface ChangeBarStyle extends CSSProperties {
  "--change-share": number;
  "--change-added": number;
  "--change-removed": number;
}

/**
 * How much of the change a row carries, split into added and removed.
 * Decorative: the counts beside it carry the numbers.
 */
export function ChangeBar({ added, removed, largestChange }: ChangeBarProps) {
  const style: ChangeBarStyle = {
    "--change-share": measureChangeShare(added + removed, largestChange),
    "--change-added": added,
    "--change-removed": removed,
  };

  return (
    <span aria-hidden="true" className={styles["bar"]} style={style}>
      <span className={styles["fill"]}>
        <span className={styles["added"]} />
        <span className={styles["removed"]} />
      </span>
    </span>
  );
}
