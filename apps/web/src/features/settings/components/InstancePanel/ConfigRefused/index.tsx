import { useTranslation } from "react-i18next";

import styles from "./ConfigRefused.module.scss";

/** The viewer is no longer an Operator; nothing on this page can lift that. */
export function ConfigRefused() {
  const { t } = useTranslation();

  return (
    <div className={styles["root"]}>
      <h2 className={styles["heading"]}>{t("instance.refusedHeading")}</h2>
      <p className={styles["detail"]}>{t("instance.operatorOnly")}</p>
    </div>
  );
}
