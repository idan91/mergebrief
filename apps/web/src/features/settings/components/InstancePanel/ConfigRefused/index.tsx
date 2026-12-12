import { useLayoutEffect, useRef } from "react";
import { useTranslation } from "react-i18next";

import styles from "./ConfigRefused.module.scss";

/**
 * The viewer is no longer an Operator; nothing on this page can lift that.
 * Replacing a panel that held focus, such as a retry the server refused, it
 * takes focus on its heading.
 */
export function ConfigRefused() {
  const { t } = useTranslation();
  const headingRef = useRef<HTMLHeadingElement>(null);

  useLayoutEffect(() => {
    const heading = headingRef.current;
    if (heading === null) {
      return;
    }
    const { activeElement, body } = heading.ownerDocument;
    if (activeElement === null || activeElement === body) {
      heading.focus();
    }
  }, []);

  return (
    <div className={styles["root"]}>
      <h2 className={styles["heading"]} ref={headingRef} tabIndex={-1}>
        {t("instance.refusedHeading")}
      </h2>
      <p className={styles["detail"]}>{t("instance.operatorOnly")}</p>
    </div>
  );
}
