import { useTranslation } from "react-i18next";

import { LIST_SKELETON_FILES } from "./consts";
import styles from "./ListSkeleton.module.scss";

/**
 * The list while its diff loads: the toolbar's line and a few open files as
 * still shapes, where the real ones land. The shapes say nothing to assistive
 * tech; the line above them does.
 */
export function ListSkeleton() {
  const { t } = useTranslation();

  return (
    <div className={styles["skeleton"]} data-testid="diff-list-skeleton">
      <p className="sr-only">{t("pulls.wait.diffLoading")}</p>
      <div aria-hidden="true">
        <div className={styles["toolbar"]}>
          <span className={styles["filter"]} />
          <span className={styles["facts"]}>
            <span className={styles["bar"]} data-size="count" />
            <span className={styles["bar"]} data-size="root" />
          </span>
          <span className={styles["action"]} />
        </div>
        <div className={styles["list"]}>
          {LIST_SKELETON_FILES.map((file) => (
            <div className={styles["file"]} key={file.id}>
              <div className={styles["row"]}>
                <span className={styles["bar"]} data-size={file.size} />
              </div>
              <div className={styles["lines"]}>
                {file.lines.map((line) => (
                  <span className={styles["line"]} key={line} />
                ))}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
