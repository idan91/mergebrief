import type { ReactNode } from "react";

import styles from "./SettingRows.module.scss";

export interface SettingRowsProps {
  /** The rows, each one a key an Operator edits. */
  children: ReactNode;
}

/** One group's edited keys as one list: a single container with a line between rows. */
export function SettingRows({ children }: SettingRowsProps) {
  return <div className={styles["rows"]}>{children}</div>;
}
