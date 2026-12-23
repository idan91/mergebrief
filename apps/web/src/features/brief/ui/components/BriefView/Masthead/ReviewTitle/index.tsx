import { useTranslation } from "react-i18next";

import styles from "./ReviewTitle.module.scss";

export interface ReviewTitleProps {
  groupCount: number;
  chunkCount: number;
}

export function ReviewTitle({ groupCount, chunkCount }: ReviewTitleProps) {
  const { t } = useTranslation();

  return (
    <div className={styles["title"]}>
      <h2>{t("combined.explanation.review")}</h2>
      <span>
        {t("combined.explanation.groups", { count: groupCount })} ·{" "}
        {t("combined.explanation.chunks", { count: chunkCount })}
      </span>
    </div>
  );
}
