import { Skeleton } from "@web/components/Skeleton";
import { FACTS_WIDTH, RAIL_SKELETON_ROWS } from "./consts";
import styles from "./RailSkeleton.module.scss";

/**
 * What the diff brings to the rail, while it loads: the facts' line and a few
 * tree rows as shapes, where the real ones land. The list beside it says the
 * diff is loading, so these stay out of the accessibility tree.
 */
export function RailSkeleton() {
  return (
    <Skeleton
      aria-hidden="true"
      className={styles["skeleton"]}
      data-testid="file-rail-skeleton"
    >
      <div className={styles["head"]}>
        <span className={styles["facts"]}>
          <Skeleton.Rectangle width={FACTS_WIDTH} />
        </span>
      </div>
      <div className={styles["tree"]}>
        {RAIL_SKELETON_ROWS.map((row) => (
          <span
            className={styles["row"]}
            data-variant={row.variant}
            key={row.id}
          >
            <Skeleton.Rectangle width={row.width} />
          </span>
        ))}
      </div>
    </Skeleton>
  );
}
