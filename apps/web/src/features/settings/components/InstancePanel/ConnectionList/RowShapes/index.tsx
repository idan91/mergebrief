import { Skeleton } from "@web/components/Skeleton";
import styles from "./RowShapes.module.scss";

export interface RowShapesProps {
  /** One name per row the group will draw. */
  rows: readonly string[];
  /** What a screen reader hears while the group is read; left out where another group says it. */
  label?: string | undefined;
}

/** The shapes of a group's rows while the list is read, one per row, in the group's own card. */
export function RowShapes({ rows, label }: RowShapesProps) {
  return (
    <li>
      <Skeleton label={label}>
        {rows.map((row) => (
          <div key={row} className={styles["shape"]}>
            <Skeleton.Rectangle className={styles["mark"]} />
            <div className={styles["text"]}>
              <Skeleton.Rectangle width="8rem" />
              <Skeleton.Rectangle width="14rem" />
            </div>
          </div>
        ))}
      </Skeleton>
    </li>
  );
}
