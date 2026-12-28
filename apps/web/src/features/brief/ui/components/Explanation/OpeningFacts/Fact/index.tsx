import type { ReactNode } from "react";

import styles from "./Fact.module.scss";

export interface FactProps {
  label: string;
  children: ReactNode;
}

/** One labelled row of the opening. */
export function Fact({ label, children }: FactProps) {
  return (
    <div className={styles["fact"]}>
      <dt>{label}</dt>
      <dd>{children}</dd>
    </div>
  );
}
