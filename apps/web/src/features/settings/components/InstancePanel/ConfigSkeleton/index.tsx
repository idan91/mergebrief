import { useTranslation } from "react-i18next";

import { Skeleton } from "@web/components/Skeleton";
import styles from "./ConfigSkeleton.module.scss";

const ROWS = ["first", "second", "third", "fourth"] as const;

/** The rows' shapes while the config is read. */
export function ConfigSkeleton() {
  const { t } = useTranslation();

  return (
    <Skeleton className={styles["skeleton"]} label={t("instance.loading")}>
      <Skeleton.Rectangle height="1.25rem" width="10rem" />
      {ROWS.map((row) => (
        <div key={row} className={styles["row"]}>
          <Skeleton.Rectangle width="60%" />
          <Skeleton.Rectangle width="80%" />
          <Skeleton.Rectangle width="50%" />
        </div>
      ))}
    </Skeleton>
  );
}
