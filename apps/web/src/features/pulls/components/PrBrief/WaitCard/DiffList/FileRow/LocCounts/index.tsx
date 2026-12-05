import { LocSign, LocSigns } from "@web/components/LocSign";
import styles from "./LocCounts.module.scss";

export interface LocCountsProps {
  added: number;
  removed: number;
}

/** Added and removed line counts in two fixed cells, so a list of them aligns; a zero leaves its cell empty. */
export function LocCounts({ added, removed }: LocCountsProps) {
  return (
    <>
      <span className={styles["cell"]}>
        {added === 0 ? null : <LocSign count={added} sign={LocSigns.ADD} />}
      </span>
      <span className={styles["cell"]}>
        {removed === 0 ? null : <LocSign count={removed} sign={LocSigns.DEL} />}
      </span>
    </>
  );
}
