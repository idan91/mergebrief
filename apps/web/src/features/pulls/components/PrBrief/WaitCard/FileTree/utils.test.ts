import { describe, expect, it } from "vitest";

import { measureRevealShift } from "./utils";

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
