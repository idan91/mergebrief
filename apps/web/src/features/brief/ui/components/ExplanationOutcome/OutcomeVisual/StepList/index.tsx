import type { VisualStep } from "types/explanation";

import { InlineCodeText } from "@web/components/InlineCodeText";
import styles from "./StepList.module.scss";

export interface StepListProps {
  steps: readonly VisualStep[];
}

export function StepList({ steps }: StepListProps) {
  return (
    <ol className={styles["steps"]}>
      {steps.map(({ label, detail }, index) => (
        <li key={index}>
          <span aria-hidden="true" className={styles["number"]}>
            {index + 1}
          </span>
          <div>
            <InlineCodeText text={label} />
            {detail ? (
              <p>
                <InlineCodeText text={detail} />
              </p>
            ) : null}
          </div>
        </li>
      ))}
    </ol>
  );
}
