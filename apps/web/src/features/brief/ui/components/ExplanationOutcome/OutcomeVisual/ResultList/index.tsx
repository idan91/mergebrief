import type { VisualResult } from "types/explanation";

import { InlineCodeText } from "@web/components/InlineCodeText";
import styles from "./ResultList.module.scss";

export interface ResultListProps {
  rows: readonly VisualResult[];
}

export function ResultList({ rows }: ResultListProps) {
  return (
    <dl className={styles["results"]}>
      {rows.map(({ label, result }, index) => (
        <div key={index}>
          <dt>
            <InlineCodeText text={label} />
          </dt>
          <dd>
            <InlineCodeText text={result} />
          </dd>
        </div>
      ))}
    </dl>
  );
}
