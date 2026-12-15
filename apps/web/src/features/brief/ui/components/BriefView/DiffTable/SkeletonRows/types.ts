import type {
  SkeletonDiffLane,
  SkeletonDiffRow,
  SkeletonInk,
} from "@web/components/Skeleton/types";

export const SkeletonRowTypes = {
  CODE: "code",
  LANE: "lane",
  FILL: "fill",
} as const;

/** A code row the plan draws. */
export interface PlannedCodeRow extends SkeletonDiffRow {
  type: typeof SkeletonRowTypes.CODE;
  key: number;
}

/** A hunk header's band, or an expand control's own row, with the arrows the card's control draws. */
export interface PlannedLane extends SkeletonDiffLane {
  type: typeof SkeletonRowTypes.LANE;
  key: number;
  arrows: 1 | 2;
}

export type PlannedRow = PlannedCodeRow | PlannedLane;

export interface PlannedFill {
  type: typeof SkeletonRowTypes.FILL;
  key: number;
  span: number;
}

export interface SkeletonPlan {
  rows: PlannedRow[];
  /** The card reserves more lines than the cap draws: a fill covers the rest. */
  filled: boolean;
  ink: SkeletonInk;
}
