import type { ReactNode } from "react";

import styles from "./AllowedRow.module.scss";

export interface AllowedRowProps {
  name: string;
  detail: string;
  /** The row's one control. */
  children: ReactNode;
}

/** The box a listed entry and a candidate share, so a candidate reads as the list row it becomes. */
export function AllowedRow({ name, detail, children }: AllowedRowProps) {
  return (
    <li className={styles["row"]}>
      <div className={styles["text"]}>
        <span className={styles["name"]}>{name}</span>
        <span className={styles["detail"]}>{detail}</span>
      </div>
      {children}
    </li>
  );
}
