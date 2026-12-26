import type { VisualResult } from "types/combined";

import { InlineCodeText } from "@web/components/InlineCodeText";
import { ToneText } from "../ToneText";
import styles from "./ResultList.module.scss";

export interface ResultListProps {
  rows: readonly VisualResult[];
}

export function ResultList({ rows }: ResultListProps) {
  return (
    <dl className={styles["results"]}>
      {rows.map(({ label, result, tone }, index) => (
        <div key={index}>
          <dt>
            <InlineCodeText text={label} />
          </dt>
          <dd>
            <ToneText text={result} tone={tone} />
          </dd>
        </div>
      ))}
    </dl>
  );
}
