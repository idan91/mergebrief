import { useTranslation } from "react-i18next";

import { Skeleton } from "@web/components/Skeleton";
import { COUNT_WIDTH, LIST_SKELETON_FILES, ROOT_WIDTH } from "./consts";
import styles from "./ListSkeleton.module.scss";

/**
 * The list while its diff loads: the toolbar's line and a few open files as
 * shapes, where the real ones land.
 */
export function ListSkeleton() {
  const { t } = useTranslation();

  return (
    <Skeleton
      data-testid="diff-list-skeleton"
      label={t("pulls.wait.diffLoading")}
    >
      <div className={styles["toolbar"]}>
        <span className={styles["facts"]}>
          <Skeleton.Rectangle width={COUNT_WIDTH} />
          <Skeleton.Rectangle width={ROOT_WIDTH} />
        </span>
        <Skeleton.Rectangle className={styles["action"]} />
      </div>
      <div className={styles["list"]}>
        {LIST_SKELETON_FILES.map((file) => (
          <div className={styles["file"]} key={file.id}>
            <div className={styles["row"]}>
              <Skeleton.Rectangle width={file.width} />
            </div>
            <div className={styles["lines"]}>
              {file.lines.map((line) => (
                <div className={styles["line"]} key={line.id}>
                  <Skeleton.Rectangle width={line.width} />
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>
    </Skeleton>
  );
}
