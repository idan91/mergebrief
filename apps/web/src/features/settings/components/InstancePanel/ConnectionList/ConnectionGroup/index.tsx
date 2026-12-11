import { useId, type ReactNode } from "react";

import styles from "./ConnectionGroup.module.scss";

export interface ConnectionGroupProps {
  /** What the group's services are: the model providers, the ticket trackers. */
  heading: string;
  /** The group's rows, or the shapes that stand in for them. */
  children: ReactNode;
  /** What the group says under its rows: a result line, a refusal, a limit. */
  footer?: ReactNode;
}

/** One kind of service on the Connections list: a heading over the card its rows share. */
export function ConnectionGroup({
  heading,
  children,
  footer,
}: ConnectionGroupProps) {
  const headingId = useId();

  return (
    <section aria-labelledby={headingId} className={styles["root"]}>
      <h3 className={styles["heading"]} id={headingId}>
        {heading}
      </h3>
      <ul className={styles["list"]}>{children}</ul>
      {footer}
    </section>
  );
}
