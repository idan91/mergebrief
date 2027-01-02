import { describe, expect, it } from "vitest";

import {
  buildRevisionTimelineViewFromDb,
  findDbTimelinePoint,
  formatRevisionKey,
  resolveDbTimeline,
} from "./dbTimeline";
import type { RevisionSummary } from "../types";

function revision(overrides: Partial<RevisionSummary>): RevisionSummary {
  return {
    headSha: "head",
    baseSha: "base",
    headIndex: 1,
    createdAt: "2026-07-06T12:00:00.000Z",
    generatedAt: "2026-07-06T12:00:00.000Z",
    comparisons: {},
    ...overrides,
  };
}

// Out of order on purpose, the resolver must sort by headIndex.
const REVISIONS: RevisionSummary[] = [
  revision({ headSha: "h2", baseSha: "b2", headIndex: 2 }),
  revision({ headSha: "h1", baseSha: "b1", headIndex: 1 }),
  revision({ headSha: "h3", baseSha: "b3-drifted", headIndex: 3 }),
];

describe("resolveDbTimeline", () => {
  it("returns undefined when there are no revisions", () => {
    expect(resolveDbTimeline(undefined, undefined)).toBeUndefined();
    expect(resolveDbTimeline([], 1)).toBeUndefined();
  });

  it("defaults to the latest revision when no rev is requested", () => {
    const selection = resolveDbTimeline(REVISIONS, undefined);
    expect(selection?.points.map((point) => point.headSha)).toEqual([
      "h1",
      "h2",
      "h3",
    ]);
    expect(selection?.selected.headSha).toBe("h3");
    expect(selection?.degraded).toBe(false);
    expect(selection?.selectedIndex).toBe(2);
    expect(selection?.points[1]?.headSha).toBe("h2");
  });
});

describe("resolveDbTimeline with a rev request", () => {
  it("selects the revision whose headIndex is the rev", () => {
    const selection = resolveDbTimeline(REVISIONS, 2);
    expect(selection?.selected.headSha).toBe("h2");
    expect(selection?.selected.baseSha).toBe("b2");
    expect(selection?.selectedIndex).toBe(1);
    expect(selection?.degraded).toBe(false);
  });

  it("degrades an unknown rev to latest with the note flag set", () => {
    const selection = resolveDbTimeline(REVISIONS, 9);
    expect(selection?.selected.headSha).toBe("h3");
    expect(selection?.degraded).toBe(true);
  });

  it("a retarget duplicate is addressable by its own rev", () => {
    const duplicates: RevisionSummary[] = [
      revision({ headSha: "h2", baseSha: "b-old", headIndex: 2 }),
      revision({ headSha: "h2", baseSha: "b-new", headIndex: 3 }),
    ];
    expect(resolveDbTimeline(duplicates, 2)?.selected.baseSha).toBe("b-old");
    expect(resolveDbTimeline(duplicates, 3)?.selected.baseSha).toBe("b-new");
  });
});

describe("buildRevisionTimelineViewFromDb", () => {
  it("keys rows by brief index, newest first, current on the selection", () => {
    const selection = resolveDbTimeline(REVISIONS, 2);
    if (selection === undefined) {
      throw new Error("no selection");
    }
    const view = buildRevisionTimelineViewFromDb(selection);
    expect(view.rows.map((row) => row.key)).toEqual(["3", "2", "1"]);
    expect(view.rows.map((row) => row.current)).toEqual([false, true, false]);
    expect(view.rows[0]?.newest).toBe(true);
  });

  it("dates a row from its generation start", () => {
    const selection = resolveDbTimeline(
      [revision({ headIndex: 1, generatedAt: "2026-09-30T10:00:00Z" })],
      undefined,
    );
    if (selection === undefined) {
      throw new Error("no selection");
    }

    const [row] = buildRevisionTimelineViewFromDb(selection).rows;

    expect(row?.at).toBe("2026-09-30T10:00:00Z");
  });

  it("formats a revision key as its brief index", () => {
    const selection = resolveDbTimeline(REVISIONS, undefined);
    expect(selection && formatRevisionKey(selection.selected)).toBe("3");
  });
});

describe("findDbTimelinePoint", () => {
  it("finds the revision a row key names, and nothing for a stale key", () => {
    const selection = resolveDbTimeline(REVISIONS, undefined);
    if (selection === undefined) {
      throw new Error("no selection");
    }
    expect(findDbTimelinePoint(selection, "2")?.headSha).toBe("h2");
    expect(findDbTimelinePoint(selection, "9")).toBeUndefined();
  });
});
