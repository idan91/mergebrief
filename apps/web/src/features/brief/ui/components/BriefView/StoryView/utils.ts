import {
  countSplitRows,
  type ChunkLayoutCounts,
} from "brief-core/chunk-layout";
import { DiffViews, type DiffView } from "@web/components/DiffRows/types";
import type { DiffLine } from "@web/utils/diffTokens/types";
import type { GroupView } from "../../../../model/utils/view-model";
import type { BriefChunk } from "../../../../model/types";
import {
  readCardCounts,
  type ChunkLayoutState,
} from "../../../../model/chunk-layout/useChunkLayout";
import {
  countExpandedRows,
  hasExpandedEdge,
} from "../../../../model/expansion/edges";
import type { EdgeExpansion } from "../../../../model/expansion/types";
import type { FileRowsCache } from "../../../../model/file-rows/cache";
import {
  DIFF_ROW_HEIGHT_PX,
  estimateChunkCardHeight,
  estimateReservedChunkCardHeight,
  type ChunkCardMetrics,
  type WrapColumns,
} from "../reading/chunk-height-model";
import { resolveChunkView } from "../utils";

// Before list offsets exist, every virtualizer thinks its group starts at zero.
// Even collapsed, this many cards fill a tall desktop below the masthead.
const INITIAL_CARD_COUNT = 24;

export function countInitialGroups(groups: readonly GroupView[]): number {
  let cards = 0;
  let count = 0;
  for (const group of groups) {
    if (cards >= INITIAL_CARD_COUNT) {
      break;
    }
    cards += group.chunks.length;
    count += 1;
  }
  return count;
}

export interface StoryChunkRowCounts {
  counts?: ChunkLayoutCounts | undefined;
  /** Rows the card's own view paints, expanded rows included. */
  diff: number;
  expanded: number;
}

export interface StoryChunkRowsInput {
  chunks: readonly BriefChunk[];
  diffView: DiffView;
  expandedEdges: ReadonlyMap<string, EdgeExpansion>;
  fileRows: FileRowsCache | undefined;
  layout: ChunkLayoutState | undefined;
}

export const NO_STORY_ROWS: StoryChunkRowCounts = { diff: 0, expanded: 0 };
const NO_DIFF: DiffLine[] = [];

/**
 * Unexpanded cards use their stored counts or range estimates. Only the
 * local path, an unavailable patch or expanded context needs the rows here.
 */
export function countStoryChunkRows(
  input: StoryChunkRowsInput,
): StoryChunkRowCounts[] {
  const { diffView, expandedEdges, fileRows, layout } = input;
  return input.chunks.map((chunk) => {
    const hasPatch = layout !== undefined && fileRows?.hasFile(chunk.file);
    const counts = readCardCounts(layout, chunk, hasPatch);
    const useReservation =
      counts !== undefined && !hasExpandedEdge(expandedEdges, chunk.id);
    if (useReservation) {
      return { ...NO_STORY_ROWS, counts };
    }

    const withRows = fileRows?.attachChunkRows(chunk) ?? chunk;
    const base = withRows.diff ?? NO_DIFF;
    const chunkView = resolveChunkView(diffView, chunk, false);
    const expanded = countExpandedRows(
      expandedEdges,
      chunk.id,
      base,
      fileRows?.getFileRows(chunk.file),
      chunkView,
    );
    const diffRows = countDiffRows(base, chunkView) + expanded;
    return { diff: diffRows, expanded, counts };
  });
}

export interface StoryChunkHeightInput {
  chunk: Pick<BriefChunk, "addedRanges" | "removedRanges">;
  /** The group's view; the card draws its own resolved from it. */
  groupView: DiffView;
  rows: StoryChunkRowCounts;
  open: boolean;
  large: boolean;
  metrics: ChunkCardMetrics;
  wrapColumns: WrapColumns;
}

export function countDiffRows(
  diff: readonly DiffLine[],
  view: DiffView,
): number {
  return view === DiffViews.SPLIT ? countSplitRows(diff) : diff.length;
}

/**
 * A story card's height before it measures, in the view its skeleton and
 * table draw: a one-sided card in a split group draws unified.
 */
export function estimateStoryChunkHeight(input: StoryChunkHeightInput): number {
  const { rows, open, large, metrics, wrapColumns } = input;
  const { counts } = rows;
  if (counts === undefined) {
    return estimateChunkCardHeight({
      diffRowCount: rows.diff,
      open,
      large,
      metrics,
    });
  }

  const view = resolveChunkView(input.groupView, input.chunk, false);
  const reserved = estimateReservedChunkCardHeight({
    counts,
    view,
    open,
    large,
    metrics,
    wrapColumns,
  });
  if (!open) {
    return reserved;
  }
  return reserved + rows.expanded * DIFF_ROW_HEIGHT_PX;
}
