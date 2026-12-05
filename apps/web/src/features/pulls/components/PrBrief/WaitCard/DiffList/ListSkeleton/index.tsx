import type { CSSProperties } from "react";
import { useTranslation } from "react-i18next";

import { DiffViews, type DiffView } from "@web/components/DiffRows/types";
import { Skeleton } from "@web/components/Skeleton";
import { SkeletonInks } from "@web/components/Skeleton/types";
import {
  COUNT_WIDTH,
  HUNK_LANE,
  LINE_DIGITS,
  LINE_RAIL,
  LIST_SKELETON_FILES,
  ROOT_WIDTH,
} from "./consts";
import styles from "./ListSkeleton.module.scss";

interface LinesStyle extends CSSProperties {
  "--skeleton-digits": number;
  "--skeleton-rail": number;
}

const LINES_STYLE: LinesStyle = {
  "--skeleton-digits": LINE_DIGITS,
  "--skeleton-rail": LINE_RAIL,
};

export interface ListSkeletonProps {
  /** The view the list will draw its diffs in. */
  view: DiffView;
}

/**
 * The list while its diff loads: the toolbar's line and a few open files,
 * where the real ones land. A file's lines are the diff rows the Brief's
 * skeleton draws, in the colourless ink: nothing says yet where the changes
 * sit. A list too narrow for two sides draws a split row unified, before its
 * width is measured too.
 */
export function ListSkeleton({ view }: ListSkeletonProps) {
  const { t } = useTranslation();
  const split = view === DiffViews.SPLIT;

  return (
    <Skeleton
      className={styles["skeleton"]}
      data-ink={SkeletonInks.NEUTRAL}
      data-testid="diff-list-skeleton"
      label={t("pulls.wait.diffLoading")}
    >
      <div className={styles["toolbar"]}>
        <span className={styles["facts"]}>
          <Skeleton.Rectangle width={COUNT_WIDTH} />
          <Skeleton.Rectangle width={ROOT_WIDTH} />
        </span>
        <Skeleton.Rectangle className={styles["action"]} />
      </div>
      <div className={styles["list"]}>
        {LIST_SKELETON_FILES.map((file) => (
          <div className={styles["file"]} key={file.id}>
            <div className={styles["row"]}>
              <Skeleton.Rectangle width={file.width} />
            </div>
            <div className={styles["lines"]} style={LINES_STYLE}>
              <Skeleton.DiffLane lane={HUNK_LANE} />
              {file.lines.map((line) => (
                <Skeleton.DiffRow key={line.id} row={line.row} split={split} />
              ))}
            </div>
          </div>
        ))}
      </div>
    </Skeleton>
  );
}
