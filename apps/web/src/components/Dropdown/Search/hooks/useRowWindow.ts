import {
  defaultRangeExtractor,
  useVirtualizer,
  type Range,
} from "@tanstack/react-virtual";
import { useEffectEvent, useLayoutEffect, useRef, type RefObject } from "react";

import {
  GROUP_HEADER_ESTIMATE_PX,
  OPTION_ESTIMATE_PX,
  ROW_GAP_PX,
  ROW_OVERSCAN,
} from "../consts";
import {
  SearchRowKinds,
  type SearchListRow,
  type SearchWindowEntry,
} from "../types";
import { findEdgeOptionIndex, pairWindowRows } from "../utils";

export interface RowWindow<Row> {
  readonly viewportRef: RefObject<HTMLDivElement | null>;
  readonly entries: SearchWindowEntry<Row>[];
  readonly totalSize: number;
  readonly measureRow: (node: Element | null) => void;
  readonly revealRow: (index: number | undefined) => void;
}

/**
 * The rows mounted for the list's scroll position, each measured as it
 * mounts. The active row stays mounted wherever the list is scrolled, so the
 * field can always name it.
 */
export function useRowWindow<Row>(
  rows: readonly SearchListRow<Row>[],
  activeIndex: number | undefined,
  shownText: string | undefined,
): RowWindow<Row> {
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const virtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => viewportRef.current,
    estimateSize: (index) =>
      rows[index]?.kind === SearchRowKinds.GROUP_HEADER
        ? GROUP_HEADER_ESTIMATE_PX
        : OPTION_ESTIMATE_PX,
    overscan: ROW_OVERSCAN,
    gap: ROW_GAP_PX,
    rangeExtractor(range: Range) {
      const mounted = defaultRangeExtractor(range);
      if (activeIndex === undefined || mounted.includes(activeIndex)) {
        return mounted;
      }
      return [...mounted, activeIndex].toSorted((left, right) => left - right);
    },
  });

  /**
   * Scrolls a row into the window. The first option brings its group's
   * header with it; the last row brings what follows the list, since the
   * virtualizer takes its last index to the scroller's own end.
   */
  function revealRow(index: number | undefined): void {
    if (index === undefined) {
      return;
    }
    if (index === findEdgeOptionIndex(rows, 1)) {
      virtualizer.scrollToOffset(0);
      return;
    }
    virtualizer.scrollToIndex(index, { align: "auto" });
  }

  // A list for new text starts from its top; the list an empty field opens
  // on starts with its chosen row in view.
  const revealOpenRow = useEffectEvent(() => revealRow(activeIndex));
  useLayoutEffect(() => {
    if (shownText !== undefined) {
      revealOpenRow();
    }
  }, [shownText]);

  return {
    viewportRef,
    entries: pairWindowRows(virtualizer.getVirtualItems(), rows),
    totalSize: virtualizer.getTotalSize(),
    measureRow: virtualizer.measureElement,
    revealRow,
  };
}
