import { describe, expect, it } from "vitest";

import { measurePrefixFloor, measureRevealShift } from "./utils";

const SCROLLER = { top: 100, bottom: 300 };

describe("measureRevealShift", () => {
  it("moves down by what a row hangs below the bottom edge", () => {
    expect(measureRevealShift({ top: 320, bottom: 348 }, SCROLLER)).toBe(48);
  });

  it("moves up by what a row sits above the top edge", () => {
    expect(measureRevealShift({ top: 60, bottom: 88 }, SCROLLER)).toBe(-40);
  });

  it("moves nothing for a row inside both edges", () => {
    expect(measureRevealShift({ top: 100, bottom: 128 }, SCROLLER)).toBe(0);
    expect(measureRevealShift({ top: 272, bottom: 300 }, SCROLLER)).toBe(0);
  });
});

describe("measurePrefixFloor", () => {
  it("holds the first four characters of a long folded prefix", () => {
    expect(measurePrefixFloor("ChangesOnlyView/RawSpanDiff/")).toBe(4);
  });

  it("holds a short prefix whole and no wider", () => {
    expect(measurePrefixFloor("ui/")).toBe(3);
  });

  it("holds nothing for a file with no folded folder", () => {
    expect(measurePrefixFloor("")).toBe(0);
  });
});
