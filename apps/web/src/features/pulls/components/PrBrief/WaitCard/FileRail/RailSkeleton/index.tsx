import { RAIL_SKELETON_ROWS } from "./consts";
import styles from "./RailSkeleton.module.scss";

/**
 * The rail while its diff loads: the filter's box and a few tree rows as
 * still shapes, where the real ones land. The list beside it says the diff is
 * loading, so these stay out of the accessibility tree.
 */
export function RailSkeleton() {
  return (
    <div
      aria-hidden="true"
      className={styles["skeleton"]}
      data-testid="file-rail-skeleton"
    >
      <div className={styles["head"]}>
        <span className={styles["field"]} />
        <span className={styles["facts"]}>
          <span className={styles["bar"]} data-size="short" />
        </span>
      </div>
      <div className={styles["tree"]}>
        {RAIL_SKELETON_ROWS.map((row) => (
          <span
            className={styles["row"]}
            data-variant={row.variant}
            key={row.id}
          >
            <span className={styles["bar"]} data-size={row.size} />
          </span>
        ))}
      </div>
    </div>
  );
}
