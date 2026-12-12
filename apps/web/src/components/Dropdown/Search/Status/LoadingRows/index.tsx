import { Skeleton } from "../../../../Skeleton";
import { LOADING_BAR_WIDTHS } from "../../consts";
import styles from "./LoadingRows.module.scss";

export interface SearchLoadingRowsProps {
  /** How many rows are on their way. */
  count: number;
  /** What a screen reader hears while they wait. */
  label: string;
}

/**
 * The rows a page is loading into: each as tall as an option, its bar where
 * the label will sit.
 */
export function SearchLoadingRows({ count, label }: SearchLoadingRowsProps) {
  const widths = LOADING_BAR_WIDTHS.slice(0, count);

  return (
    <Skeleton label={label}>
      {widths.map((width) => (
        <span className={styles["row"]} key={width}>
          <Skeleton.Rectangle width={width} />
        </span>
      ))}
    </Skeleton>
  );
}
