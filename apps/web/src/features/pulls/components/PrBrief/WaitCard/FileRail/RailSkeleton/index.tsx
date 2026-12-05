import { RAIL_SKELETON_ROWS } from "./consts";
import styles from "./RailSkeleton.module.scss";

/**
 * What the diff brings to the rail, while it loads: the facts' line and a few
 * tree rows as still shapes, where the real ones land. The list beside it
 * says the diff is loading, so these stay out of the accessibility tree.
 */
export function RailSkeleton() {
  return (
    <div aria-hidden="true" data-testid="file-rail-skeleton">
      <span className={styles["facts"]}>
        <span className={styles["bar"]} data-size="short" />
      </span>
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
