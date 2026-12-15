import type { CSSProperties } from "react";
import { useTranslation } from "react-i18next";

import type { ChunkLayoutCounts } from "brief-core/chunk-layout";
import { DiffViews, type DiffView } from "@web/components/DiffRows/types";
import { Skeleton } from "@web/components/Skeleton";
import {
  estimateReservedRowsHeight,
  resolveWrapHistogram,
  type WrapColumns,
} from "../../reading/chunk-height-model";
import { MIN_LINE_DIGITS } from "./consts";
import { compactSkeletonRows, planSkeletonRows } from "./row-plan";
import styles from "./SkeletonRows.module.scss";
import { SkeletonRowTypes } from "./types";

interface SkeletonStyle extends CSSProperties {
  "--skeleton-block-size": string;
  "--skeleton-digits": number;
}

export interface SkeletonRowsProps {
  counts: ChunkLayoutCounts;
  view: DiffView;
  wrapColumns: WrapColumns;
  /** Digits the card's widest line number takes. */
  digits?: number;
}

/**
 * The rows a card will draw once its code lands, at the height the stored
 * counts reserve, so the page's layout holds when the code replaces them:
 * the diff's own anatomy in muted ink where stored row runs say where the
 * changes sit, a colourless shape where none does. The shared skeleton
 * sweeps its band across while the card waits.
 */
export function SkeletonRows({
  counts,
  view,
  wrapColumns,
  digits = MIN_LINE_DIGITS,
}: SkeletonRowsProps) {
  const { t } = useTranslation();
  const plan = planSkeletonRows(counts, view, wrapColumns);
  const split = view === DiffViews.SPLIT;
  const { columns } = resolveWrapHistogram(counts, view, wrapColumns);
  const reservedHeight = estimateReservedRowsHeight(counts, view, wrapColumns);
  const style: SkeletonStyle = {
    "--skeleton-block-size": `${String(reservedHeight)}px`,
    "--skeleton-digits": Math.max(digits, MIN_LINE_DIGITS),
  };
  const rows = compactSkeletonRows(plan).map((row) => {
    if (row.type === SkeletonRowTypes.LANE) {
      return <Skeleton.DiffLane key={row.key} lane={row} />;
    }
    if (row.type === SkeletonRowTypes.FILL) {
      const runStyle = {
        blockSize: `calc(var(--diff-line-box) * ${String(row.span)})`,
      };
      return <div className={styles["fill"]} key={row.key} style={runStyle} />;
    }
    return (
      <Skeleton.DiffRow
        columns={columns}
        key={row.key}
        row={row}
        split={split}
      />
    );
  });
  const fill = plan.filled ? (
    <div className={styles["fill"]} data-testid="skeleton-fill" />
  ) : null;

  return (
    <Skeleton
      className={styles["skeleton"]}
      data-ink={plan.ink}
      data-testid="skeleton-rows"
      data-view={view}
      label={t("brief.diff.loading")}
      style={style}
    >
      {rows}
      {fill}
    </Skeleton>
  );
}
