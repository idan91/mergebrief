import { useTranslation } from "react-i18next";

import { ReadBackLines } from "../ReadBackLines";
import type { ReadBack } from "../setting-save/types";
import styles from "./HeldChangeSummary.module.scss";

export interface HeldChangeSummaryProps {
  /** The change in words, as the editor that made it says it. */
  summary: string;
  /** The new value as marked lines, for a setting a sentence cannot say; the summary then heads them. */
  readBack?: ReadBack | undefined;
}

/** The change a dialog holds unsaved, named so the Operator knows what the dialog saves. */
export function HeldChangeSummary({
  summary,
  readBack,
}: HeldChangeSummaryProps) {
  const { t } = useTranslation();

  return (
    <dl className={styles["change"]}>
      <dt className={styles["label"]}>{t("instance.heldChange.label")}</dt>
      <dd className={styles["text"]}>{summary}</dd>
      {readBack !== undefined && (
        <dd className={styles["readBack"]}>
          <ReadBackLines readBack={readBack} />
        </dd>
      )}
    </dl>
  );
}
