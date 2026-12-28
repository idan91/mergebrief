import type { ReactNode } from "react";

import { InlineCodeText } from "@web/components/InlineCodeText";
import styles from "./SectionHeading.module.scss";

export interface SectionHeadingProps {
  id: string;
  title: string;
  count: number;
  /** It sits inside another section, so it takes the level below. */
  nested?: boolean | undefined;
  /** A control for the whole section, at the end of the line. */
  children?: ReactNode;
}

export function SectionHeading({
  id,
  title,
  count,
  nested = false,
  children,
}: SectionHeadingProps) {
  const Heading = nested ? "h4" : "h3";

  return (
    <div className={styles["heading"]}>
      <Heading id={id} tabIndex={-1}>
        <InlineCodeText text={title} />
      </Heading>
      <span className={styles["count"]}>{count}</span>
      {children}
    </div>
  );
}
