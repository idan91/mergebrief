import { CombinedVisualTones, type VisualStep } from "types/combined";

import { InlineCodeText } from "@web/components/InlineCodeText";
import { ToneText } from "../ToneText";
import styles from "./StepList.module.scss";

export interface StepListProps {
  steps: readonly VisualStep[];
}

export function StepList({ steps }: StepListProps) {
  return (
    <ol className={styles["steps"]}>
      {steps.map(
        ({ label, detail, tone = CombinedVisualTones.NEUTRAL }, index) => (
          <li key={index} data-tone={tone}>
            <span aria-hidden="true" className={styles["number"]}>
              {index + 1}
            </span>
            <div>
              <ToneText text={label} tone={tone} />
              {detail ? (
                <p>
                  <InlineCodeText text={detail} />
                </p>
              ) : null}
            </div>
          </li>
        ),
      )}
    </ol>
  );
}
