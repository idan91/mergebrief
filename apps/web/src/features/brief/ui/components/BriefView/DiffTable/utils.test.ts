import {
  countChunkLayout,
  findExpansionGaps,
  parseUnifiedDiffPatch,
  sliceChunkDiff,
  type ChunkRanges,
} from "brief-core/chunk-layout";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { DiffLine } from "@web/utils/diffTokens/types";
import type { BriefChunk } from "../../../../model/types";
import {
  type ExpandableEdge,
  RowRefKinds,
} from "../../../../model/expansion/types";
import type { DiffRowView } from "./diff-row-view";
import { pairSplitRows } from "@web/components/DiffRows/pairSplitRows";
import type { SiblingSpan } from "../../../../model/utils/sibling-spans";
import { RailSides, LineSelectionSteps } from "./types";
import type { ComparisonRun } from "../../../../model/comparison/runs";
import { makeRowRefs } from "@web/features/brief/test-utils";
import { placeExpandableEdges } from "../../../../model/expansion/edges";
import { GuestRowReasons } from "../../../../model/types";
import type { GuestRowResolution } from "../../../utils/guest-rows";
import {
  collectGuestReasons,
  deriveSideRail,
  collectOldSideRuns,
  collectDragBaseIndexes,
  findSelectionStep,
  frameSpans,
  frameSpansOnPairs,
  groupEdgesByRow,
  holdFirstPaint,
  resolveBeforeRowEdges,
  resolveHunkRowEdges,
  resolveSpanLines,
  resolveSpanRangeOwner,
  resolveSelectionSides,
  resolveStepAnchor,
  mapToBaseIndexes,
  resolveRowRef,
  unzipPairsByOwner,
} from "./utils";
import { FIRST_PAINT_ATTRIBUTE } from "./consts";

const ROWS: DiffLine[] = [
  { kind: "ctx", origin: "expanded", content: "k", oldLine: 9, newLine: 9 },
  { kind: "del", origin: "expanded", content: "x1", oldLine: 10 },
  { kind: "del", origin: "expanded", content: "x2", oldLine: 11 },
  { kind: "add", origin: "expanded", content: "y1", newLine: 10 },
  { kind: "add", origin: "expanded", content: "y2", newLine: 11 },
  { kind: "ctx", content: "own", oldLine: 12, newLine: 12 },
];
const SPANS: SiblingSpan[] = [
  { start: 1, end: 2, owner: "x" },
  { start: 3, end: 4, owner: "y" },
];

describe("frameSpans", () => {
  it("frames a unified span on its own rows", () => {
    expect(frameSpans(SPANS)).toEqual([
      { owner: "x", headerAt: 1, endAt: 2, rows: [1, 2] },
      { owner: "y", headerAt: 3, endAt: 4, rows: [3, 4] },
    ]);
  });
});

describe("frameSpansOnPairs", () => {
  it("leaves a pair that straddles two owners unframed", () => {
    const pairs = pairSplitRows(ROWS);

    expect(frameSpansOnPairs(SPANS, pairs)).toEqual([]);
  });

  it("frames the pairs whose two cells share the owner, once per pair", () => {
    const rows: DiffLine[] = [
      { kind: "del", origin: "expanded", content: "x1", oldLine: 10 },
      { kind: "add", origin: "expanded", content: "x2", newLine: 10 },
      { kind: "add", origin: "expanded", content: "x3", newLine: 11 },
      { kind: "ctx", content: "own", oldLine: 11, newLine: 12 },
    ];
    const spans: SiblingSpan[] = [{ start: 0, end: 2, owner: "x" }];

    expect(frameSpansOnPairs(spans, pairSplitRows(rows))).toEqual([
      { owner: "x", headerAt: 0, endAt: 2, rows: [0, 1, 2] },
    ]);
  });

  it("closes a frame at the pair where the owner changes", () => {
    const rows: DiffLine[] = [
      { kind: "add", origin: "expanded", content: "x1", newLine: 10 },
      { kind: "del", origin: "expanded", content: "x2", oldLine: 11 },
      { kind: "add", origin: "expanded", content: "y1", newLine: 11 },
      { kind: "add", origin: "expanded", content: "y2", newLine: 12 },
    ];
    const spans: SiblingSpan[] = [
      { start: 0, end: 0, owner: "x" },
      { start: 1, end: 1, owner: "x" },
      { start: 2, end: 3, owner: "y" },
    ];

    expect(frameSpansOnPairs(spans, pairSplitRows(rows))).toEqual([
      { owner: "x", headerAt: 0, endAt: 0, rows: [0] },
      { owner: "y", headerAt: 3, endAt: 3, rows: [3] },
    ]);
  });
});

describe("resolveSpanLines", () => {
  it("reads the new side of the changed rows and skips context", () => {
    const rows: DiffLine[] = [
      { kind: "del", origin: "expanded", content: "x", oldLine: 20 },
      {
        kind: "ctx",
        origin: "expanded",
        content: "k",
        oldLine: 21,
        newLine: 19,
      },
      { kind: "add", origin: "expanded", content: "y", newLine: 20 },
      { kind: "add", origin: "expanded", content: "y", newLine: 21 },
    ];

    expect(resolveSpanLines(rows, [0, 1, 2, 3])).toEqual({
      side: "new",
      from: 20,
      to: 21,
    });
  });

  it("reads the old side when the span only deletes", () => {
    const rows: DiffLine[] = [
      { kind: "del", origin: "expanded", content: "x", oldLine: 20 },
      {
        kind: "ctx",
        origin: "expanded",
        content: "k",
        oldLine: 21,
        newLine: 19,
      },
      { kind: "del", origin: "expanded", content: "x", oldLine: 22 },
    ];

    expect(resolveSpanLines(rows, [0, 1, 2])).toEqual({
      side: "old",
      from: 20,
      to: 22,
    });
  });
});

describe("unzipPairsByOwner", () => {
  const owners: Record<number, string> = { 1: "x", 2: "x", 3: "y", 4: "y" };

  it("splits a pair whose sides belong to different owners", () => {
    const pairs = unzipPairsByOwner(
      pairSplitRows(ROWS),
      (index) => owners[index],
    );

    expect(pairs.map((pair) => [pair.left?.index, pair.right?.index])).toEqual([
      [0, 0],
      [1, undefined],
      [2, undefined],
      [undefined, 3],
      [undefined, 4],
      [5, 5],
    ]);
    expect(new Set(pairs.map((pair) => pair.key)).size).toBe(pairs.length);
  });

  it("keeps a pair the chunk's own rows or one owner share", () => {
    const pairs = unzipPairsByOwner(pairSplitRows(ROWS), () => undefined);

    expect(pairs).toHaveLength(4);
  });
});

const EXPANDED = RowRefKinds.EXPANDED;

describe("resolveRowRef", () => {
  it("names every row its own base row when nothing is spliced", () => {
    expect(resolveRowRef(undefined, 3)).toEqual({
      kind: RowRefKinds.BASE,
      baseIndex: 3,
    });
  });

  it("reads the row's ref through the splice", () => {
    const refs = makeRowRefs([0, EXPANDED, 1]);

    expect(resolveRowRef(refs, 1)).toEqual({ kind: RowRefKinds.EXPANDED });
    expect(resolveRowRef(refs, 2)).toEqual({
      kind: RowRefKinds.BASE,
      baseIndex: 1,
    });
  });
});

describe("mapToBaseIndexes", () => {
  it("returns the indexes untouched when nothing is spliced", () => {
    expect(mapToBaseIndexes([2, 3], undefined)).toEqual([2, 3]);
  });

  it("maps rendered indexes to base ones through the splice", () => {
    const refs = makeRowRefs([0, 5, 6, EXPANDED]);

    expect(mapToBaseIndexes([1, 2], refs)).toEqual([5, 6]);
  });

  it("answers nothing when a picked row is expanded context", () => {
    const refs = makeRowRefs([0, 5, 6, EXPANDED]);

    expect(mapToBaseIndexes([2, 3], refs)).toBeUndefined();
  });
});

describe("collectDragBaseIndexes", () => {
  it("keeps the base rows of a drag and drops the expanded ones", () => {
    const refs = makeRowRefs([4, EXPANDED, 5, 6]);

    expect([...collectDragBaseIndexes(new Set([0, 1, 3]), refs)]).toEqual([
      4, 6,
    ]);
  });
});

describe("findSelectionStep", () => {
  const HUNKED: DiffLine[] = [
    { kind: "hunk", content: "@@ -9,3 +9,3 @@" },
    { kind: "ctx", content: "k", oldLine: 9, newLine: 9 },
    { kind: "del", content: "x1", oldLine: 10 },
    { kind: "del", content: "x2", oldLine: 11 },
    { kind: "add", content: "y1", newLine: 10 },
    { kind: "hunk", content: "@@ -40,1 +40,1 @@" },
    { kind: "ctx", content: "tail", oldLine: 40, newLine: 40 },
  ];
  const HUNKED_PAIRS = pairSplitRows(HUNKED);

  it("steps a unified row to its neighbour", () => {
    const { UP, DOWN } = LineSelectionSteps;

    expect(findSelectionStep(HUNKED, HUNKED_PAIRS, 2, undefined, DOWN)).toBe(3);
    expect(findSelectionStep(HUNKED, HUNKED_PAIRS, 2, undefined, UP)).toBe(1);
  });

  it("stops a unified step at a hunk row and at the table's ends", () => {
    const { UP, DOWN } = LineSelectionSteps;

    expect(
      findSelectionStep(HUNKED, HUNKED_PAIRS, 4, undefined, DOWN),
    ).toBeUndefined();
    expect(
      findSelectionStep(HUNKED, HUNKED_PAIRS, 1, undefined, UP),
    ).toBeUndefined();
    expect(
      findSelectionStep(HUNKED, HUNKED_PAIRS, 6, undefined, DOWN),
    ).toBeUndefined();
  });

  it("passes over deleted rows when only head lines can be held", () => {
    const { UP, DOWN } = LineSelectionSteps;

    expect(
      findSelectionStep(HUNKED, HUNKED_PAIRS, 1, undefined, DOWN, true),
    ).toBe(4);
    expect(
      findSelectionStep(HUNKED, HUNKED_PAIRS, 4, undefined, UP, true),
    ).toBe(1);
    expect(
      findSelectionStep(HUNKED, HUNKED_PAIRS, 2, undefined, DOWN, true),
    ).toBe(4);
    expect(
      findSelectionStep(HUNKED, HUNKED_PAIRS, 3, undefined, UP, true),
    ).toBe(1);
  });

  it("finds no head line past deleted rows that end at a hunk row", () => {
    const { UP, DOWN } = LineSelectionSteps;
    const deletedToHunk: DiffLine[] = [
      { kind: "hunk", content: "@@ -8,2 +8,1 @@" },
      { kind: "del", content: "x0", oldLine: 8 },
      { kind: "ctx", content: "k", oldLine: 9, newLine: 8 },
      { kind: "del", content: "x1", oldLine: 10 },
      { kind: "del", content: "x2", oldLine: 11 },
    ];
    const pairs = pairSplitRows(deletedToHunk);

    expect(
      findSelectionStep(deletedToHunk, pairs, 2, undefined, DOWN, true),
    ).toBeUndefined();
    expect(
      findSelectionStep(deletedToHunk, pairs, 2, undefined, UP, true),
    ).toBeUndefined();
  });

  it("steps a split cell to the next line its own side shows", () => {
    const { UP, DOWN } = LineSelectionSteps;

    expect(findSelectionStep(HUNKED, HUNKED_PAIRS, 2, "left", DOWN)).toBe(3);
    expect(findSelectionStep(HUNKED, HUNKED_PAIRS, 4, "right", UP)).toBe(1);
  });

  it("passes over a pair whose side is empty, up to the hunk row", () => {
    const { DOWN } = LineSelectionSteps;

    expect(
      findSelectionStep(HUNKED, HUNKED_PAIRS, 4, "right", DOWN),
    ).toBeUndefined();
    expect(
      findSelectionStep(HUNKED, HUNKED_PAIRS, 3, "left", DOWN),
    ).toBeUndefined();
  });

  it("steps nowhere from a row its side does not show", () => {
    const { DOWN } = LineSelectionSteps;

    expect(
      findSelectionStep(HUNKED, HUNKED_PAIRS, 4, "left", DOWN),
    ).toBeUndefined();
  });
});

describe("resolveStepAnchor", () => {
  const makeUnifiedRow = (index: number) => ({ index, side: undefined });
  const CROSSING = { first: "left", last: "right" } as const;

  it("starts from the focused row when it is outside the selection", () => {
    expect(
      resolveStepAnchor([2, 3], makeUnifiedRow(6), false, undefined).index,
    ).toBe(6);
    expect(
      resolveStepAnchor([], makeUnifiedRow(6), false, undefined).index,
    ).toBe(6);
  });

  it("keeps the far end when the focused row is the selection's first", () => {
    expect(
      resolveStepAnchor([2, 3, 4], makeUnifiedRow(2), true, undefined).index,
    ).toBe(4);
  });

  it("keeps the first row when focus is on any later selected row", () => {
    expect(
      resolveStepAnchor([2, 3, 4], makeUnifiedRow(4), true, undefined).index,
    ).toBe(2);
    expect(
      resolveStepAnchor([2, 3, 4], makeUnifiedRow(3), true, undefined).index,
    ).toBe(2);
  });

  it("keeps a lone selected row as the anchor", () => {
    expect(
      resolveStepAnchor([2], makeUnifiedRow(2), true, undefined).index,
    ).toBe(2);
  });

  it("keeps the held end of a crossing selection on its own side", () => {
    const fromLast = { index: 2, side: "right" } as const;
    const fromFirst = { index: 1, side: "left" } as const;

    expect(resolveStepAnchor([1, 2], fromLast, true, CROSSING)).toEqual({
      index: 1,
      side: "left",
    });
    expect(resolveStepAnchor([1, 2], fromFirst, true, CROSSING)).toEqual({
      index: 2,
      side: "right",
    });
  });

  it("starts a new selection on the focused side", () => {
    const outside = { index: 6, side: "left" } as const;

    expect(resolveStepAnchor([1, 2], outside, false, CROSSING)).toEqual(
      outside,
    );
  });
});

describe("resolveSelectionSides", () => {
  it("puts both ends of a one-sided selection on that side", () => {
    const selection = { side: "old", startLine: 3, endLine: 5 } as const;

    expect(resolveSelectionSides(selection)).toEqual({
      first: "left",
      last: "left",
    });
  });

  it("puts each end of a crossing selection on its own side", () => {
    const selection = {
      side: "new",
      startSide: "old",
      startLine: 10,
      endLine: 10,
    } as const;

    expect(resolveSelectionSides(selection)).toEqual({
      first: "left",
      last: "right",
    });
  });
});

describe("resolveSpanRangeOwner", () => {
  const owners = new Map([["c2", { id: "c2" }]]) as unknown as ReadonlyMap<
    string,
    BriefChunk
  >;
  const views = [
    { isCommentable: true },
    { isCommentable: true },
    { isCommentable: false },
  ] as unknown as DiffRowView[];

  it("names the one owner of a commentable range inside a span", () => {
    const byRow = new Map([
      [0, "c2"],
      [1, "c2"],
    ]);

    expect(resolveSpanRangeOwner([0, 1], byRow, views, owners)?.id).toBe("c2");
  });

  it("refuses a range that leaves the span or crosses context", () => {
    const byRow = new Map([
      [0, "c2"],
      [1, "c3"],
      [2, "c2"],
    ]);

    expect(resolveSpanRangeOwner([0, 1], byRow, views, owners)).toBeUndefined();
    expect(
      resolveSpanRangeOwner(
        [0, 2],
        new Map([
          [0, "c2"],
          [2, "c2"],
        ]),
        views,
        owners,
      ),
    ).toBeUndefined();
  });
});

describe("expand slot edges", () => {
  const makeEdge = (direction: "up" | "down") =>
    ({ gap: { edge: { direction } } }) as unknown as ExpandableEdge;
  const byRow = new Map([
    [3, [makeEdge("down")]],
    [4, [makeEdge("up"), makeEdge("down")]],
    [7, [makeEdge("up")]],
  ]);

  it("gives a hunk row its own edges plus the up edge right under it", () => {
    const own = resolveHunkRowEdges(byRow, 3);

    expect(own.map((candidate) => candidate.gap.edge.direction)).toEqual([
      "down",
      "up",
    ]);
  });

  it("keeps a row's up edge off the row under a hunk header", () => {
    const ctx = { kind: "ctx", content: "" } as DiffLine;
    const hunk = { kind: "hunk", content: "" } as DiffLine;

    expect(resolveBeforeRowEdges(byRow, 4, ctx, hunk)).toHaveLength(1);
    expect(resolveBeforeRowEdges(byRow, 7, ctx, ctx)).toHaveLength(1);
    expect(resolveBeforeRowEdges(byRow, 3, hunk, ctx)).toHaveLength(0);
  });

  it("hosts nothing when the header above took the row's only up edge", () => {
    const ctx = { kind: "ctx", content: "" } as DiffLine;
    const hunk = { kind: "hunk", content: "" } as DiffLine;

    expect(resolveBeforeRowEdges(byRow, 7, ctx, hunk)).toHaveLength(0);
    expect(resolveBeforeRowEdges(byRow, 7, ctx, undefined)).toHaveLength(1);
  });
});

describe("deriveSideRail", () => {
  const oldRun: ComparisonRun = {
    chunkId: "c1",
    file: "src/a.ts",
    rowIndexes: [1, 2],
    kind: "added",
  };
  const newRun: ComparisonRun = {
    chunkId: "c1",
    file: "src/a.ts",
    rowIndexes: [5, 6],
    kind: "added",
  };
  const touchesOld = (run: ComparisonRun) => run === oldRun;
  function stubView(
    run: ComparisonRun | undefined,
    caps: { start?: boolean; end?: boolean } = {},
  ): DiffRowView {
    return {
      id: "r",
      isCommentable: true,
      revRun: run,
      revMark: undefined,
      isRevStart: caps.start === true,
      isRevEnd: caps.end === true,
      rowComments: [],
      rowAddressedComments: [],
      isSelected: false,
      showComposer: false,
    };
  }

  it("exposes both sides of a replacement with one jump on the edge", () => {
    const left = stubView(oldRun, { start: true });
    const right = stubView(oldRun, { end: true });
    expect(
      deriveSideRail({
        side: RailSides.EDGE,
        own: left,
        other: right,
        hasSeam: true,
        touchesOld,
      }),
    ).toEqual({ run: oldRun, isJump: true, isStart: true, isEnd: true });
    expect(
      deriveSideRail({
        side: RailSides.SEAM,
        own: right,
        other: left,
        hasSeam: true,
        touchesOld,
      }),
    ).toEqual({ run: oldRun, isJump: false, isStart: true, isEnd: true });
  });

  it("exposes an addition from either gutter and jumps to the seam", () => {
    const left = stubView(undefined);
    const right = stubView(newRun, { start: true, end: true });
    expect(
      deriveSideRail({
        side: RailSides.SEAM,
        own: right,
        other: left,
        hasSeam: true,
        touchesOld,
      }),
    ).toEqual({ run: newRun, isJump: true, isStart: true, isEnd: true });
    expect(
      deriveSideRail({
        side: RailSides.EDGE,
        own: left,
        other: right,
        hasSeam: true,
        touchesOld,
      }),
    ).toEqual({ run: newRun, isJump: false, isStart: true, isEnd: true });
  });

  it("gives the edge the old-touching run when a pair straddles two runs", () => {
    const left = stubView(oldRun, { end: true });
    const right = stubView(newRun, { start: true });
    expect(
      deriveSideRail({
        side: RailSides.EDGE,
        own: left,
        other: right,
        hasSeam: true,
        touchesOld,
      }),
    ).toEqual({ run: oldRun, isJump: false, isStart: false, isEnd: true });
    expect(
      deriveSideRail({
        side: RailSides.SEAM,
        own: right,
        other: left,
        hasSeam: true,
        touchesOld,
      }),
    ).toEqual({ run: newRun, isJump: true, isStart: true, isEnd: false });
  });

  it("keeps both jump targets when two runs start on the same pair", () => {
    const left = stubView(oldRun, { start: true });
    const right = stubView(newRun, { start: true });
    const shared = { hasSeam: true, touchesOld: () => true };
    const edge = deriveSideRail({
      ...shared,
      side: RailSides.EDGE,
      own: left,
      other: right,
    });
    const seam = deriveSideRail({
      ...shared,
      side: RailSides.SEAM,
      own: right,
      other: left,
    });
    expect(edge.isJump).toBe(true);
    expect(seam.isJump).toBe(true);
  });

  it("paints nothing where neither side has a run", () => {
    expect(
      deriveSideRail({
        side: RailSides.EDGE,
        own: stubView(undefined),
        other: undefined,
        hasSeam: true,
        touchesOld,
      }),
    ).toEqual({ run: undefined, isJump: false, isStart: false, isEnd: false });
  });

  it("paints every run on the edge when the view has no seam", () => {
    expect(
      deriveSideRail({
        side: RailSides.EDGE,
        own: stubView(newRun, { start: true }),
        other: undefined,
        hasSeam: false,
        touchesOld,
      }),
    ).toEqual({ run: newRun, isJump: true, isStart: true, isEnd: false });
  });
});

describe("collectOldSideRuns", () => {
  it("keeps the runs holding a deleted base row", () => {
    const withDeletion: ComparisonRun = {
      chunkId: "c1",
      file: "src/a.ts",
      rowIndexes: [1, 3],
      kind: "added",
    };
    const additionsOnly: ComparisonRun = {
      chunkId: "c1",
      file: "src/a.ts",
      rowIndexes: [4],
      kind: "added",
    };
    const oldSide = collectOldSideRuns([withDeletion, additionsOnly], ROWS);

    expect(oldSide.has(withDeletion)).toBe(true);
    expect(oldSide.has(additionsOnly)).toBe(false);
  });
});

describe("collectGuestReasons", () => {
  it("lists each inert reason once, skipping commentable and full-width rows", () => {
    const rows: (GuestRowResolution | undefined)[] = [
      undefined,
      { commentable: true, chunkId: "c1", side: "new", line: 10 },
      { commentable: false, reason: GuestRowReasons.REMOVED_BEFORE_HEAD },
      { commentable: false, reason: GuestRowReasons.NOT_IN_PR_DIFF },
      { commentable: false, reason: GuestRowReasons.REMOVED_BEFORE_HEAD },
    ];

    expect(collectGuestReasons(rows)).toEqual([
      GuestRowReasons.REMOVED_BEFORE_HEAD,
      GuestRowReasons.NOT_IN_PR_DIFF,
    ]);
  });
});

const TWO_HUNK_PATCH = [
  "@@ -1,6 +1,7 @@",
  " a",
  "-b",
  "+B",
  "+B2",
  " c",
  " d",
  " e",
  "@@ -40,3 +41,4 @@",
  " x",
  "+y",
  " z",
].join("\n");

const LONG_HUNK_PATCH = [
  "@@ -1,10 +1,10 @@",
  "-a",
  "+A",
  " b",
  " c",
  " d",
  " e",
  " f",
  " g",
  "-h",
  "+H",
  " i",
  " j",
].join("\n");

interface ExpandRowCase {
  title: string;
  patch: string;
  chunk: ChunkRanges;
}

const EXPAND_ROW_CASES: ExpandRowCase[] = [
  {
    title: "two hunks",
    patch: TWO_HUNK_PATCH,
    chunk: {
      addedRanges: [
        { start: 2, end: 3 },
        { start: 42, end: 42 },
      ],
      removedRanges: [{ start: 2, end: 2 }],
    },
  },
  {
    title: "a gap the slice opens inside one hunk",
    patch: LONG_HUNK_PATCH,
    chunk: {
      addedRanges: [
        { start: 1, end: 1 },
        { start: 8, end: 8 },
      ],
      removedRanges: [
        { start: 1, end: 1 },
        { start: 8, end: 8 },
      ],
    },
  },
  {
    title: "a slice starting on another hunk's context",
    patch: TWO_HUNK_PATCH,
    chunk: { addedRanges: [{ start: 42, end: 42 }], removedRanges: [] },
  },
  {
    title: "a deletion-led run",
    patch: LONG_HUNK_PATCH,
    chunk: { addedRanges: [], removedRanges: [{ start: 8, end: 8 }] },
  },
];

/** The rows DiffTable draws an expand control on of their own, trailing row included. */
function countDrawnExpandRows(rows: readonly DiffLine[]): number {
  const gaps = findExpansionGaps(rows);
  const edges = placeExpandableEdges("c1", gaps, gaps, new Map());
  const edgesByRow = groupEdgesByRow(edges);
  const ownRows = rows.filter((row, index) => {
    const own = resolveBeforeRowEdges(edgesByRow, index, row, rows[index - 1]);
    return own.length > 0;
  });
  const trailing = edgesByRow.get(rows.length) ?? [];

  return ownRows.length + (trailing.length > 0 ? 1 : 0);
}

describe("expand rows against the stored layout counts", () => {
  it.each(EXPAND_ROW_CASES)(
    "counts what DiffTable draws on $title",
    (expandCase) => {
      const fileRows = parseUnifiedDiffPatch(expandCase.patch);
      const slice = sliceChunkDiff(fileRows, expandCase.chunk);
      const counts = countChunkLayout(fileRows, expandCase.chunk);

      expect(countDrawnExpandRows(slice)).toBe(counts.expandRows);
    },
  );

  it("covers at least one slice that draws expand rows of its own", () => {
    const drawn = EXPAND_ROW_CASES.map((expandCase) => {
      const fileRows = parseUnifiedDiffPatch(expandCase.patch);
      return countDrawnExpandRows(sliceChunkDiff(fileRows, expandCase.chunk));
    });

    expect(Math.max(...drawn)).toBeGreaterThan(0);
  });
});

describe("holdFirstPaint", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  function stubFrames(): () => void {
    const queue: FrameRequestCallback[] = [];
    vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => {
      queue.push(callback);
      return queue.length;
    });
    vi.stubGlobal("cancelAnimationFrame", (id: number) => {
      queue[id - 1] = () => undefined;
    });
    return () => {
      const due = queue.splice(0);
      due.forEach((callback) => callback(0));
    };
  }

  function makeNode() {
    const attributes = new Set<string>();
    const node = {
      setAttribute: (name: string) => attributes.add(name),
      removeAttribute: (name: string) => attributes.delete(name),
    } as unknown as HTMLElement;
    return { node, attributes };
  }

  it("marks the table until a whole frame has rendered it", () => {
    const runFrame = stubFrames();
    const { node, attributes } = makeNode();

    holdFirstPaint(node);
    runFrame();

    expect(attributes.has(FIRST_PAINT_ATTRIBUTE)).toBe(true);
    runFrame();
    expect(attributes.has(FIRST_PAINT_ATTRIBUTE)).toBe(false);
  });

  it("drops the pending frame when the table unmounts first", () => {
    const runFrame = stubFrames();
    const { node, attributes } = makeNode();

    const release = holdFirstPaint(node);
    release?.();
    runFrame();
    runFrame();

    expect(attributes.has(FIRST_PAINT_ATTRIBUTE)).toBe(true);
  });

  it("survives a requestAnimationFrame that runs its callback at once", () => {
    vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => {
      callback(0);
      return 1;
    });
    vi.stubGlobal("cancelAnimationFrame", () => undefined);
    const { node, attributes } = makeNode();

    holdFirstPaint(node);

    expect(attributes.has(FIRST_PAINT_ATTRIBUTE)).toBe(false);
  });

  it("does nothing on a detach", () => {
    expect(holdFirstPaint(null)).toBeUndefined();
  });
});
