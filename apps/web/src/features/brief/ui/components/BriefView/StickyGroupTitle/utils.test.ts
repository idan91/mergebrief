// @vitest-environment jsdom
import { describe, expect, it } from "vitest";

import { findPinnedGroupIndex } from "./utils";

function makeAnchor(bottom: number) {
  const anchor = document.createElement("div");
  anchor.getBoundingClientRect = () => new DOMRect(0, 0, 1, bottom);
  return anchor;
}

function makeRow(top: number) {
  return new DOMRect(0, top, 1, 34);
}

describe("findPinnedGroupIndex", () => {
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
      expect(findPinnedGroupIndex(anchors, makeRow(465))).toBe(0);
      expect(findPinnedGroupIndex(anchors, makeRow(466))).toBe(-1);
    } finally {
      last.remove();
    }
  });

  it("waits for the new heading to clear and follows reverse jumps", () => {
    expect(findPinnedGroupIndex(anchors, makeRow(599))).toBe(-1);
    expect(findPinnedGroupIndex(anchors, makeRow(600))).toBe(1);
    expect(findPinnedGroupIndex(anchors, makeRow(525))).toBe(-1);
    expect(findPinnedGroupIndex(anchors, makeRow(100))).toBe(0);
    expect(findPinnedGroupIndex(anchors, makeRow(99))).toBe(-1);
    expect(findPinnedGroupIndex([], makeRow(0))).toBe(-1);
  });
});
