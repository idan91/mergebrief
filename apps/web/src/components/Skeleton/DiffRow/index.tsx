import type { CSSProperties } from "react";

import { SkeletonSideKinds, type SkeletonDiffRow } from "../types";
import styles from "./DiffRow.module.scss";
import { DiffText } from "./DiffText";

interface DiffRowStyle extends CSSProperties {
  "--skeleton-span": number;
}

export interface DiffRowProps {
  row: SkeletonDiffRow;
  split: boolean;
  /** Columns the view's code cell wraps at. Left out where code never wraps. */
  columns?: number;
}

/**
 * One code row of a diff, as a `Skeleton` draws it: the old and new line
 * numbers and the code in the unified view, each side's number and code in
 * the split view. A number the row's kind does not carry draws blank. The
 * skeleton's `data-ink` picks the ink, and its `--skeleton-digits` the
 * number columns' width. A caller whose rows carry no rail sets
 * `--skeleton-rail` to 0. A skeleton that names itself the
 * `skeleton-diff-list` container has its split rows drawn unified while it
 * is narrower than two sides need.
 */
export function DiffRow({ row, split, columns }: DiffRowProps) {
  const style: DiffRowStyle = { "--skeleton-span": row.span };
  const { left, right } = row;

  const drawsUnified = !split || right === undefined;
  if (drawsUnified) {
    const oldNumber =
      left.kind === SkeletonSideKinds.ADDED
        ? SkeletonSideKinds.EMPTY
        : left.kind;
    const newNumber =
      left.kind === SkeletonSideKinds.REMOVED
        ? SkeletonSideKinds.EMPTY
        : left.kind;
    return (
      <div
        className={styles["code"]}
        data-variant={left.kind}
        data-view="unified"
        style={style}
      >
        <span className={styles["number"]} data-variant={oldNumber} />
        <span className={styles["number"]} data-variant={newNumber} />
        <DiffText columns={columns} side={left} span={row.span} />
      </div>
    );
  }

  return (
    <div className={styles["code"]} data-view="split" style={style}>
      <span className={styles["number"]} data-variant={left.kind} />
      <DiffText columns={columns} side={left} span={row.span} />
      <span className={styles["number"]} data-variant={right.kind} />
      <DiffText columns={columns} side={right} span={row.span} />
    </div>
  );
}
