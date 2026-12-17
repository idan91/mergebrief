// @vitest-environment jsdom
import { describe, expect, it } from "vitest";

import { findPassedHeading } from "./utils";

function makeHeading(bottom: number) {
  const heading = document.createElement("h2");
  heading.getBoundingClientRect = () => new DOMRect(0, 0, 1, bottom);
  return heading;
}

describe("findPassedHeading", () => {
  it("waits for the last line and follows skipped groups in both directions", () => {
    const headings = [makeHeading(80), makeHeading(600), makeHeading(940)];
    expect(findPassedHeading(headings, 79)).toBe(-1);
    expect(findPassedHeading(headings, 80)).toBe(0);
    expect(findPassedHeading(headings, 950)).toBe(2);
    expect(findPassedHeading(headings, 939)).toBe(1);
  });

  it("leaves an empty story without a pinned title", () => {
    expect(findPassedHeading([], 80)).toBe(-1);
  });
});
