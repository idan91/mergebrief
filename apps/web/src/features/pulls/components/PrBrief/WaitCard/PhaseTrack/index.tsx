import type { GenerationPartsView } from "contract";
import { useTranslation } from "react-i18next";

import styles from "./PhaseTrack.module.scss";
import { TrackStep } from "./TrackStep";
import { deriveTrackSteps } from "./utils";

export interface PhaseTrackProps {
  status: "pending" | "running";
  /** The wire phase, an open string: one outside the vocabulary starts no step. */
  phase: string | undefined;
  parts: GenerationPartsView | undefined;
}

/**
 * Where the run is: one step per phase, generation split into its parts. Not
 * a live region and never focused: the page's own polite regions announce a
 * change.
 */
export function PhaseTrack({ status, phase, parts }: PhaseTrackProps) {
  const { t } = useTranslation();
  const steps = deriveTrackSteps({ status, phase, parts });

  return (
    <ol
      aria-label={t("pulls.wait.track.label")}
      className={styles["steps"]}
      // oxlint-disable-next-line jsx-a11y/no-redundant-roles -- WebKit drops list semantics under list-style: none without it
      role="list"
    >
      {steps.map((step) => (
        <TrackStep key={step.phase} step={step} />
      ))}
    </ol>
  );
}
