import {
  SkeletonSideKinds,
  type SkeletonDiffLane,
  type SkeletonDiffRow,
} from "@web/components/Skeleton/types";
import { makeSkeletonSide } from "@web/components/Skeleton/utils";

/** A line's code width in columns, indentation included: a fixed cycle, so a re-render never reshuffles the rows. */
const ROW_COLUMNS = [26, 44, 18, 35, 52, 22, 31, 12, 40, 28];

/** A line's leading whitespace in columns, on the same cycle. */
const ROW_INDENTS = [0, 2, 4, 4, 2, 2, 4, 6, 4, 0];

interface SkeletonLine {
  id: string;
  row: SkeletonDiffRow;
}

/** Context rows alone: nothing says yet where a file's changes sit. Both sides are drawn where the view is split. */
function buildLines(count: number): readonly SkeletonLine[] {
  return Array.from({ length: count }, (_, line) => {
    const cycle = line % ROW_COLUMNS.length;
    const side = makeSkeletonSide(
      SkeletonSideKinds.CONTEXT,
      ROW_COLUMNS[cycle] ?? 0,
      ROW_INDENTS[cycle] ?? 0,
      line,
    );
    return {
      id: `line-${String(line)}`,
      row: { span: 1, left: side, right: side },
    };
  });
}

/** The toolbar's count and the root's name, as wide as the text they stand for. */
export const COUNT_WIDTH = "4rem";
export const ROOT_WIDTH = "7.5rem";

/** Digits the line number columns are drawn for. */
export const LINE_DIGITS = 3;

/** The rail's width ahead of a row: the wait page's diff table draws none. */
export const LINE_RAIL = 0;

/** A file's hunk header: the band and its text, with none of the Brief's expand arrows. */
export const HUNK_LANE: SkeletonDiffLane = {
  band: true,
  arrows: 0,
  header: 22,
};

/** The files a loading list draws, each open on a few lines. */
export const LIST_SKELETON_FILES = [
  { id: "file-1", width: "48%", lines: buildLines(6) },
  { id: "file-2", width: "34%", lines: buildLines(10) },
  { id: "file-3", width: "22%", lines: buildLines(3) },
] as const;
