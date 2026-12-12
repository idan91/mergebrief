import type { SpendView } from "contract";
import { useTranslation } from "react-i18next";

import type { SpendReading } from "../types";
import styles from "./SpendSentence.module.scss";

export interface SpendSentenceProps {
  view: SpendView;
  reading: SpendReading;
}

/** Under the meter: which runs briefed in parts took several of today's, then when the count resets. */
export function SpendSentence({ view, reading }: SpendSentenceProps) {
  const { t } = useTranslation();
  const reset = reading.localIsUtc
    ? t("spend.resetsUtc", {
        utc: reading.resetUtc,
        relative: reading.resetRelative,
      })
    : t("spend.resetsLocal", {
        local: reading.resetLocal,
        utc: reading.resetUtc,
        relative: reading.resetRelative,
      });
  const sentence =
    view.largeRuns === undefined
      ? reset
      : `${t("spend.largeBreakdown", {
          count: view.largeRuns.runs,
          units: view.largeRuns.units,
        })} ${reset}`;

  return <p className={styles["sentence"]}>{sentence}</p>;
}
