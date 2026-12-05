import type { ValueOf } from "types/utils";

/**
 * How a skeleton's diff rows are inked, written as `data-ink` on the
 * skeleton: the diff's anatomy in muted colour, or a colourless shape where
 * nothing says where the changes sit.
 */
export const SkeletonInks = {
  MIRROR: "mirror",
  NEUTRAL: "neutral",
} as const;
export type SkeletonInk = ValueOf<typeof SkeletonInks>;

/** What one side of a skeleton's diff row stands for. */
export const SkeletonSideKinds = {
  CONTEXT: "context",
  ADDED: "added",
  REMOVED: "removed",
  EMPTY: "empty",
} as const;
export type SkeletonSideKind = ValueOf<typeof SkeletonSideKinds>;

export interface SkeletonSide {
  kind: SkeletonSideKind;
  /** Leading whitespace, in columns. */
  indent: number;
  /** Display width, in columns, indentation included. */
  width: number;
  /** Where the neutral ink breaks the bar between tokens, in columns past the indent. */
  breaks: readonly number[];
}

/** A diff's code row: one side in the unified view, both in the split view. */
export interface SkeletonDiffRow {
  /** Lines the row takes: more than one where its code wraps. */
  span: number;
  left: SkeletonSide;
  right?: SkeletonSide;
}

/** A hunk header's band, or an expand control's own row. */
export interface SkeletonDiffLane {
  /** A hunk header draws the band; an expand control's own row does not. */
  band: boolean;
  /** Expand arrows drawn at the lane's start: none, up, or up and down. */
  arrows: 0 | 1 | 2;
  /** Header text width, in columns of the lane's small type; 0 draws none. */
  header: number;
}
