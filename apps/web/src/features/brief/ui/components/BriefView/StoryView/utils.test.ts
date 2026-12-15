import { describe, expect, it } from "vitest";

import type { ChunkLayoutCounts } from "brief-core/chunk-layout";
import { DiffViews } from "@web/components/DiffRows/types";
import {
  COLLAPSED_CARD_HEIGHT_PX,
  DESKTOP_CARD_METRICS,
  DESKTOP_WRAP_COLUMNS,
  DIFF_ROW_HEIGHT_PX,
  estimateChunkCardHeight,
  estimateReservedChunkCardHeight,
  derivePhoneWrapColumns,
} from "../reading/chunk-height-model";
import type { BriefChunk } from "../../../../model/types";
import { createFileRowsCache } from "../../../../model/file-rows/cache";
import { buildBriefViewModel } from "../../../../model/utils/view-model";
import { briefFixture, stubLazyDiff } from "../../../../test-utils/fixtures";
import {
  countInitialGroups,
  countStoryChunkRows,
  estimateStoryChunkHeight,
} from "./utils";

describe("countInitialGroups", () => {
  it("shares the first screen across groups until a long list fills it", () => {
    const first = buildBriefViewModel(briefFixture).groups[0]!;
    const small = { ...first, chunks: first.chunks.slice(0, 1) };
    const large = {
      ...first,
      chunks: Array.from({ length: 25 }, () => first.chunks[0]!),
    };
    expect(countInitialGroups([small, small])).toBe(2);
    expect(countInitialGroups([small, large, small])).toBe(2);
    expect(countInitialGroups([large, large])).toBe(1);
  });
});

const TWO_SIDED = {
  addedRanges: [{ start: 10, end: 21 }],
  removedRanges: [{ start: 10, end: 21 }],
};
const ADDED_ONLY = {
  addedRanges: [{ start: 1, end: 12 }],
  removedRanges: [],
};

/** Twelve rows about 100 columns wide: one line unified, two in a split half. */
const MID_WIDTH_COUNTS: ChunkLayoutCounts = {
  rows: 13,
  hunkRows: 1,
  expandRows: 0,
  splitRows: 13,
  lineWidths: { counts: [0, 0, 12, 0, 0, 0, 0, 0, 0], overflowColumns: 0 },
};

const NO_EXPANDED = { diff: 0, expanded: 0 };

describe("estimateStoryChunkHeight", () => {
  it("sizes a one-sided card in a split group in the unified view", () => {
    const height = estimateStoryChunkHeight({
      chunk: ADDED_ONLY,
      groupView: DiffViews.SPLIT,
      rows: { ...NO_EXPANDED, counts: MID_WIDTH_COUNTS },
      open: true,
      metrics: DESKTOP_CARD_METRICS,
      wrapColumns: DESKTOP_WRAP_COLUMNS,
      large: false,
    });
    const unified = estimateReservedChunkCardHeight({
      counts: MID_WIDTH_COUNTS,
      view: DiffViews.UNIFIED,
      open: true,
      metrics: DESKTOP_CARD_METRICS,
      wrapColumns: DESKTOP_WRAP_COLUMNS,
    });
    const split = estimateReservedChunkCardHeight({
      counts: MID_WIDTH_COUNTS,
      view: DiffViews.SPLIT,
      open: true,
      metrics: DESKTOP_CARD_METRICS,
      wrapColumns: DESKTOP_WRAP_COLUMNS,
    });

    expect(split).toBeGreaterThan(unified);
    expect(height).toBe(unified);
  });

  it("sizes a two-sided card in the same split group in the split view", () => {
    const height = estimateStoryChunkHeight({
      chunk: TWO_SIDED,
      groupView: DiffViews.SPLIT,
      rows: { ...NO_EXPANDED, counts: MID_WIDTH_COUNTS },
      open: true,
      metrics: DESKTOP_CARD_METRICS,
      wrapColumns: DESKTOP_WRAP_COLUMNS,
      large: false,
    });

    expect(height).toBe(
      estimateReservedChunkCardHeight({
        counts: MID_WIDTH_COUNTS,
        view: DiffViews.SPLIT,
        open: true,
        metrics: DESKTOP_CARD_METRICS,
        wrapColumns: DESKTOP_WRAP_COLUMNS,
      }),
    );
  });

  it("adds expanded rows to an open card and not to a closed one", () => {
    const rows = { diff: 0, expanded: 4 };
    const input = {
      chunk: TWO_SIDED,
      groupView: DiffViews.UNIFIED,
      rows: { ...rows, counts: MID_WIDTH_COUNTS },
      large: false,
      metrics: DESKTOP_CARD_METRICS,
      wrapColumns: DESKTOP_WRAP_COLUMNS,
    };
    const reservedOpen = estimateReservedChunkCardHeight({
      counts: MID_WIDTH_COUNTS,
      view: DiffViews.UNIFIED,
      open: true,
      metrics: DESKTOP_CARD_METRICS,
      wrapColumns: DESKTOP_WRAP_COLUMNS,
    });

    expect(estimateStoryChunkHeight({ ...input, open: true })).toBe(
      reservedOpen + 4 * DIFF_ROW_HEIGHT_PX,
    );
    expect(estimateStoryChunkHeight({ ...input, open: false })).toBe(
      COLLAPSED_CARD_HEIGHT_PX,
    );
  });

  it("wraps a phone card's reservation at the phone's columns", () => {
    const input = {
      chunk: TWO_SIDED,
      groupView: DiffViews.UNIFIED,
      rows: { ...NO_EXPANDED, counts: MID_WIDTH_COUNTS },
      open: true,
      large: false,
      metrics: DESKTOP_CARD_METRICS,
    };
    const phoneColumns = derivePhoneWrapColumns({
      widthPx: 390,
      cardBleeds: true,
    });
    const phone = estimateStoryChunkHeight({
      ...input,
      wrapColumns: phoneColumns,
    });

    expect(phone).toBe(
      estimateReservedChunkCardHeight({
        counts: MID_WIDTH_COUNTS,
        view: DiffViews.UNIFIED,
        open: true,
        metrics: DESKTOP_CARD_METRICS,
        wrapColumns: phoneColumns,
      }),
    );
    expect(phone).toBeGreaterThan(
      estimateStoryChunkHeight({ ...input, wrapColumns: DESKTOP_WRAP_COLUMNS }),
    );
  });

  it("sizes a card without counts from its row count", () => {
    const height = estimateStoryChunkHeight({
      chunk: ADDED_ONLY,
      groupView: DiffViews.SPLIT,
      rows: { diff: 7, expanded: 0 },
      open: true,
      metrics: DESKTOP_CARD_METRICS,
      wrapColumns: DESKTOP_WRAP_COLUMNS,
      large: false,
    });

    expect(height).toBe(
      estimateChunkCardHeight({
        diffRowCount: 7,
        open: true,
        large: false,
        metrics: DESKTOP_CARD_METRICS,
      }),
    );
  });
});

function makeStoryChunk(id: string): BriefChunk {
  return {
    id,
    changeGroupId: "g1",
    file: `src/${id}.ts`,
    concern: "implementation",
    role: "core",
    loc: { added: 2, deleted: 0 },
    addedRanges: [{ start: 1, end: 2 }],
    removedRanges: [],
    riskSurface: [],
    diff: [
      { kind: "hunk", content: "@@ -0,0 +1,2 @@" },
      { kind: "add", content: "a", newLine: 1 },
      { kind: "add", content: "b", newLine: 2 },
    ],
  } as BriefChunk;
}

describe("countStoryChunkRows", () => {
  it("never reads the rows of a stored, unexpanded card", () => {
    const { entry: chunk, reads } = stubLazyDiff(makeStoryChunk("c1"));

    const rows = countStoryChunkRows({
      chunks: [chunk],
      diffView: DiffViews.UNIFIED,
      expandedEdges: new Map(),
      fileRows: undefined,
      layout: {
        codePending: false,
        counts: {
          chunks: new Map([["c1", MID_WIDTH_COUNTS]]),
          files: new Map(),
        },
      },
    });

    expect(rows).toEqual([{ ...NO_EXPANDED, counts: MID_WIDTH_COUNTS }]);
    expect(reads()).toBe(0);
  });

  it("keeps the range estimate without reading the lazy patch", () => {
    const { entry: chunk, reads } = stubLazyDiff(makeStoryChunk("c1"));
    const input = {
      chunks: [chunk],
      diffView: DiffViews.UNIFIED,
      expandedEdges: new Map(),
      fileRows: createFileRowsCache(new Map([[chunk.file, "patch"]])),
      layout: { codePending: false, counts: undefined },
    };
    const pending = countStoryChunkRows({
      ...input,
      fileRows: undefined,
      layout: { codePending: true, counts: undefined },
    });
    const landed = countStoryChunkRows(input);
    expect(landed).toEqual(pending);
    expect(landed[0]?.counts?.rows).toBeGreaterThan(0);
    expect(reads()).toBe(0);
  });

  it("counts the local card's sliced rows without a layout provider", () => {
    const rows = countStoryChunkRows({
      chunks: [makeStoryChunk("c1")],
      diffView: DiffViews.UNIFIED,
      expandedEdges: new Map(),
      fileRows: undefined,
      layout: undefined,
    });

    expect(rows).toEqual([{ diff: 3, expanded: 0 }]);
  });

  it("reads a stored card's rows once the reader expanded an edge", () => {
    const { entry: chunk, reads } = stubLazyDiff(makeStoryChunk("c1"));
    const range = { start: 3, end: 5 };

    const rows = countStoryChunkRows({
      chunks: [chunk],
      diffView: DiffViews.UNIFIED,
      expandedEdges: new Map([["c1:3:down", { range, ranges: [range] }]]),
      fileRows: undefined,
      layout: {
        codePending: false,
        counts: {
          chunks: new Map([["c1", MID_WIDTH_COUNTS]]),
          files: new Map(),
        },
      },
    });

    expect(rows).toEqual([{ diff: 6, expanded: 3, counts: MID_WIDTH_COUNTS }]);
    expect(reads()).toBeGreaterThan(0);
  });
});
