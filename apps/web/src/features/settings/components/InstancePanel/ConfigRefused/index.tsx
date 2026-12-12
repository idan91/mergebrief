import { useLayoutEffect, useRef } from "react";
import { useTranslation } from "react-i18next";

import styles from "./ConfigRefused.module.scss";

export interface ConfigRefusedProps {
  /** Whether it replaced a block whose control held focus, such as a retry the server refused. */
  takesFocus: boolean;
}

/**
 * The viewer is no longer an Operator; nothing on this page can lift that.
 * Replacing a retry the server refused, it takes the focus that retry lost
 * on its heading. A refusal the page opens on leaves focus where it is.
 */
export function ConfigRefused({ takesFocus }: ConfigRefusedProps) {
  const { t } = useTranslation();
  const headingRef = useRef<HTMLHeadingElement>(null);

  useLayoutEffect(() => {
    const heading = headingRef.current;
    if (!takesFocus || heading === null) {
      return;
    }
    const { activeElement, body } = heading.ownerDocument;
    if (activeElement === null || activeElement === body) {
      heading.focus();
    }
  }, [takesFocus]);

  return (
    <div className={styles["root"]}>
      <h2 className={styles["heading"]} ref={headingRef} tabIndex={-1}>
        {t("instance.refusedHeading")}
      </h2>
      <p className={styles["detail"]}>{t("instance.operatorOnly")}</p>
    </div>
  );
}
