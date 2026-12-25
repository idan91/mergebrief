import { useTranslation } from "react-i18next";
import { Button } from "@web/components/Button";
import MergeBriefMark from "@web/components/icons/mergebrief-mark.svg?react";
import { MarkLoader } from "@web/components/MarkLoader";
import {
  MarkLoaderSizes,
  MarkLoaderTones,
} from "@web/components/MarkLoader/types";
import { RunPhases, type Run } from "../types";
import { describeRun } from "./utils";
import styles from "./RunCard.module.scss";

export interface RunCardProps {
  run: Run;
  /** An older explanation shows below the card. */
  outdated: boolean;
  /** Absent when asking is not possible or could not help. */
  onAsk: (() => void) | undefined;
}

/** One shape for the offer, the wait and the failure, so nothing around it moves between them. */
export function RunCard({ run, outdated, onAsk }: RunCardProps) {
  const { t } = useTranslation();
  const { heading, detail, action } = describeRun(t, run, outdated);
  const running = run.phase === RunPhases.RUNNING;

  return (
    <div className={styles["card"]} data-phase={run.phase}>
      {running ? (
        <MarkLoader
          tone={MarkLoaderTones.BRAND}
          size={MarkLoaderSizes.LG}
          testId="explanation-progress"
        />
      ) : (
        <MergeBriefMark
          className={styles["mark"]}
          aria-hidden="true"
          focusable="false"
        />
      )}
      <div className={styles["copy"]}>
        <p className={styles["heading"]} role="status">
          {heading}
        </p>
        <p className={styles["detail"]}>{detail}</p>
      </div>
      {onAsk && !running ? (
        <Button className={styles["action"]} onClick={onAsk}>
          {action}
        </Button>
      ) : null}
    </div>
  );
}
