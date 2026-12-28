import { useTranslation } from "react-i18next";
import { GenerationStatuses } from "types/generations";

import styles from "./PhaseTrack.module.scss";
import { TrackStep } from "./TrackStep";
import { StepStates, type PhaseTrackInput } from "./types";
import { deriveTrackSteps } from "./utils";

export interface PhaseTrackProps {
  status: PhaseTrackInput["status"];
  phase: PhaseTrackInput["phase"];
  parts: PhaseTrackInput["parts"];
  explainsEveryBrief?: PhaseTrackInput["explainsEveryBrief"];
}

/**
 * Where the run is: one step per phase, generation split into its parts. Not
 * a live region and never focused: the page's own polite regions announce a
 * change.
 */
export function PhaseTrack({
  status,
  phase,
  parts,
  explainsEveryBrief,
}: PhaseTrackProps) {
  const { t } = useTranslation();
  const steps = deriveTrackSteps({ status, phase, parts, explainsEveryBrief });
  const hasActiveStep = steps.some((step) => step.state === StepStates.ACTIVE);
  const fallbackKey =
    status === GenerationStatuses.PENDING
      ? "pulls.wait.track.waiting"
      : "pulls.wait.track.generating";
  const compactStatus = hasActiveStep ? undefined : t(fallbackKey);

  return (
    <ol
      aria-label={t("pulls.wait.track.label")}
      className={styles["steps"]}
      // oxlint-disable-next-line jsx-a11y/no-redundant-roles -- WebKit drops list semantics under list-style: none without it
      role="list"
    >
      {steps.map((step, index) => {
        const statusLabel = index === 0 ? compactStatus : undefined;
        return (
          <TrackStep key={step.phase} step={step} compactStatus={statusLabel} />
        );
      })}
    </ol>
  );
}
