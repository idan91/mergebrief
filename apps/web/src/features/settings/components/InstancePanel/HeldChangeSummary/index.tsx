import { useTranslation } from "react-i18next";

import styles from "./HeldChangeSummary.module.scss";

export interface HeldChangeSummaryProps {
  /** The change in words, as the editor that made it says it. */
  summary: string;
}

/** The change a dialog holds unsaved, named so the Operator knows what the dialog saves. */
export function HeldChangeSummary({ summary }: HeldChangeSummaryProps) {
  const { t } = useTranslation();

  return (
    <dl className={styles["change"]}>
      <dt className={styles["label"]}>{t("instance.heldChange.label")}</dt>
      <dd className={styles["text"]}>{summary}</dd>
    </dl>
  );
}
