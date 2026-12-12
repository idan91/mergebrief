import { useTranslation } from "react-i18next";

import { deriveCountTail } from "./utils";
import styles from "./SpendCount.module.scss";

export interface SpendCountProps {
  startedRuns: number;
  /** The daily cap; absent on an uncapped Instance. */
  cap: number | undefined;
}

/**
 * Today's runs against the cap, with what is left beside them. The space
 * between the halves is a text node a flex line drops, so the line still
 * reads as two phrases to assistive tech.
 */
export function SpendCount({ startedRuns, cap }: SpendCountProps) {
  const { t } = useTranslation();

  if (cap === undefined) {
    return (
      <p className={styles["line"]}>
        <strong className={styles["used"]}>
          {t("spend.startedRuns", { count: startedRuns })}
        </strong>{" "}
        <span>{t("spend.noCap")}</span>
      </p>
    );
  }

  const tail = deriveCountTail(startedRuns, cap);

  return (
    <p className={styles["line"]}>
      <strong className={styles["used"]}>
        {t("spend.usedOfCap", { count: cap, started: startedRuns })}
      </strong>{" "}
      <span>{t(tail.key, { runs: tail.runs })}</span>
    </p>
  );
}
