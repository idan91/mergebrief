// @vitest-environment jsdom
import { describe, expect, it } from "vitest";

import { findPinnedGroupIndex } from "./utils";

const HEADING_HEIGHT = 60;
const VIEWPORT_HEIGHT = 400;

function makeHeading(top: number) {
  const heading = document.createElement("h2");
  heading.getBoundingClientRect = () => new DOMRect(0, top, 1, HEADING_HEIGHT);
  return heading;
}

function makeViewport(top: number) {
  return new DOMRect(0, top, 1, VIEWPORT_HEIGHT);
}

describe("findPinnedGroupIndex", () => {
  const headings = [makeHeading(100), makeHeading(600), makeHeading(1200)];

  it("hides the row from the next heading's first visible pixel through its last", () => {
    expect(findPinnedGroupIndex(headings, makeViewport(200))).toBe(0);
    expect(findPinnedGroupIndex(headings, makeViewport(201))).toBe(-1);
    expect(findPinnedGroupIndex(headings, makeViewport(659))).toBe(-1);
    expect(findPinnedGroupIndex(headings, makeViewport(660))).toBe(1);
  });

  it("follows jumps in both directions and clears above the story", () => {
    expect(findPinnedGroupIndex(headings, makeViewport(1300))).toBe(2);
    expect(findPinnedGroupIndex(headings, makeViewport(700))).toBe(1);
    expect(findPinnedGroupIndex(headings, makeViewport(0))).toBe(-1);
    expect(findPinnedGroupIndex([], makeViewport(0))).toBe(-1);
  });
});
