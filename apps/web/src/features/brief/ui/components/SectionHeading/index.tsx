import type { ReactNode } from "react";

import styles from "./SectionHeading.module.scss";

export interface SectionHeadingProps {
  id: string;
  title: ReactNode;
  count: number;
  level?: 2 | 3 | 4;
  /** A control for the whole section, at the end of the line. */
  children?: ReactNode;
}

export function SectionHeading({
  id,
  title,
  count,
  level = 3,
  children,
}: SectionHeadingProps) {
  const Heading = `h${level}` as const;

  return (
    <div className={styles["heading"]}>
      <Heading id={id} tabIndex={-1}>
        {title}
      </Heading>
      <span className={styles["count"]}>{count}</span>
      {children}
    </div>
  );
}
