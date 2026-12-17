// @vitest-environment jsdom
import { describe, expect, it } from "vitest";

import { readPinnedGroup } from "./utils";

function makeAnchor(bottom: number) {
  const anchor = document.createElement("div");
  anchor.getBoundingClientRect = () => new DOMRect(0, 0, 1, bottom);
  return anchor;
}

function makeRow(top: number) {
  return new DOMRect(0, top, 1, 34);
}

describe("readPinnedGroup", () => {
  const anchors = [
    { heading: makeAnchor(100), section: makeAnchor(512), lastChunkId: "last" },
    {
      heading: makeAnchor(600),
      section: makeAnchor(1200),
      lastChunkId: undefined,
    },
  ];

  it("releases the group at the last chunk, before its trailing gap", () => {
    const last = makeAnchor(500);
    last.id = "last";
    document.body.append(last);
    try {
      expect(readPinnedGroup(anchors, makeRow(465)).index).toBe(0);
      expect(readPinnedGroup(anchors, makeRow(466)).index).toBeUndefined();
    } finally {
      last.remove();
    }
  });

  it("hands focus to the upcoming heading and ends at the last card", () => {
    expect(readPinnedGroup(anchors, makeRow(99)).focusTarget).toBe(
      anchors[0]?.heading,
    );
    expect(readPinnedGroup(anchors, makeRow(525)).focusTarget).toBe(
      anchors[1]?.heading,
    );
    expect(readPinnedGroup(anchors, makeRow(600)).focusTarget).toBe(
      anchors[1]?.heading,
    );
    expect(readPinnedGroup(anchors, makeRow(1200)).focusTarget).toBe(
      anchors[1]?.section,
    );
    expect(readPinnedGroup([], makeRow(0)).focusTarget).toBeUndefined();
  });

  it("waits for the new heading to clear and follows reverse jumps", () => {
    expect(readPinnedGroup(anchors, makeRow(599)).index).toBeUndefined();
    expect(readPinnedGroup(anchors, makeRow(600)).index).toBe(1);
    expect(readPinnedGroup(anchors, makeRow(525)).index).toBeUndefined();
    expect(readPinnedGroup(anchors, makeRow(100)).index).toBe(0);
    expect(readPinnedGroup(anchors, makeRow(99)).index).toBeUndefined();
    expect(readPinnedGroup([], makeRow(0)).index).toBeUndefined();
  });
});
