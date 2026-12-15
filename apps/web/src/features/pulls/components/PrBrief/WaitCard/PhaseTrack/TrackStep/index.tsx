import { useTranslation } from "react-i18next";

import { Icon } from "@web/components/Icon";
import { IconNames, IconSizes } from "@web/components/Icon/types";
import { ScreenReaderOnly } from "@web/components/ScreenReaderOnly";
import { STEP_LABEL_KEYS, STEP_STATE_KEYS, STEP_WEIGHTS } from "../consts";
import { StepStates, type PhaseStep } from "../types";
import styles from "./TrackStep.module.scss";

export interface TrackStepProps {
  step: PhaseStep;
  compactStatus: string | undefined;
}

/** One phase: its rail of segments and its label, read aloud with its state. */
export function TrackStep({ step, compactStatus }: TrackStepProps) {
  const { t } = useTranslation();
  const label = t(STEP_LABEL_KEYS[step.phase]);
  const stateWord = t(STEP_STATE_KEYS[step.state]);
  const spoken = t("pulls.wait.track.stepState", {
    step: label,
    state: stateWord,
  });
  const weight = { flexGrow: STEP_WEIGHTS[step.phase] };

  return (
    <li className={styles["step"]} data-state={step.state} style={weight}>
      <span aria-hidden="true" className={styles["rail"]}>
        {step.segments.map((segment, part) => (
          <span
            className={styles["segment"]}
            data-state={segment}
            data-testid="phase-track-segment"
            // A segment's position is its identity: segments never reorder.
            key={part}
          />
        ))}
      </span>
      <span aria-hidden="true" className={styles["label"]}>
        {step.state === StepStates.DONE ? (
          <Icon name={IconNames.CHECK} size={IconSizes.SM} />
        ) : null}
        {label}
      </span>
      {compactStatus === undefined ? null : (
        <span aria-hidden="true" className={styles["compactStatus"]}>
          {compactStatus}
        </span>
      )}
      <ScreenReaderOnly>{spoken}</ScreenReaderOnly>
    </li>
  );
}
