import { useTranslation } from "react-i18next";

import { Skeleton } from "@web/components/Skeleton";
import styles from "./ConfigSkeleton.module.scss";

const ROWS = ["first", "second", "third", "fourth"] as const;

/** The rows' shapes while the config is read. */
export function ConfigSkeleton() {
  const { t } = useTranslation();

  return (
    <Skeleton label={t("instance.loading")}>
      <div className={styles["group"]}>
        <div className={styles["heading"]}>
          <Skeleton.Rectangle width="10rem" />
        </div>
        {ROWS.map((row) => (
          <div key={row} className={styles["row"]}>
            <Skeleton.Rectangle width="60%" />
            <Skeleton.Rectangle width="80%" />
            <Skeleton.Rectangle width="50%" />
          </div>
        ))}
      </div>
    </Skeleton>
  );
}
