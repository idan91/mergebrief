import type { ReactNode } from "react";

import styles from "./SectionHeading.module.scss";

export interface SectionHeadingProps {
  id: string;
  title: string;
  count: number;
  /** A control for the whole section, at the end of the line. */
  children?: ReactNode;
}

export function SectionHeading({
  id,
  title,
  count,
  children,
}: SectionHeadingProps) {
  return (
    <div className={styles["heading"]}>
      <h3 id={id}>{title}</h3>
      <span className={styles["count"]}>{count}</span>
      {children}
    </div>
  );
}
