import type { CSSProperties } from "react";

import type { SkeletonDiffLane } from "../types";
import styles from "./DiffLane.module.scss";

interface LaneStyle extends CSSProperties {
  "--skeleton-header": number;
}

export interface DiffLaneProps {
  lane: SkeletonDiffLane;
}

/**
 * A diff's hunk header as a `Skeleton` draws it: the band, the expand arrows
 * its table draws and the header's text. With no band it is an expand
 * control's own row.
 */
export function DiffLane({ lane }: DiffLaneProps) {
  const style: LaneStyle = { "--skeleton-header": lane.header };
  const variant = lane.band ? "hunk" : "expand";

  return (
    <div
      className={styles["lane"]}
      data-arrows={lane.arrows}
      data-variant={variant}
      style={style}
    />
  );
}
