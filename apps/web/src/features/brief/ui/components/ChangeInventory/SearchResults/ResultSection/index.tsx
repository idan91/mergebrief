import { useState, type ReactNode } from "react";

import { Icon } from "@web/components/Icon";
import {
  IconNames,
  IconRotations,
  IconSizes,
} from "@web/components/Icon/types";
import { RowButton, RowButtonVariants } from "@web/components/RowButton";
import styles from "./ResultSection.module.scss";

export interface ResultSectionProps {
  label: string;
  count: number;
  children: ReactNode;
}

/** One kind of search result under its own heading, which folds the list away and keeps the count. */
export function ResultSection({ label, count, children }: ResultSectionProps) {
  const [expanded, setExpanded] = useState(true);
  const rotation = expanded ? IconRotations.NONE : IconRotations.THREE_QUARTERS;

  return (
    <section>
      <h2 className={styles["heading"]}>
        <RowButton
          aria-expanded={expanded}
          className={styles["toggle"]}
          variant={RowButtonVariants.ITEM}
          onClick={() => setExpanded(!expanded)}
        >
          <span className={styles["caret"]}>
            <Icon
              name={IconNames.CARET_DOWN}
              rotation={rotation}
              size={IconSizes.SM}
            />
          </span>
          {label} <span className={styles["count"]}>{count}</span>
        </RowButton>
      </h2>
      {expanded ? children : null}
    </section>
  );
}
