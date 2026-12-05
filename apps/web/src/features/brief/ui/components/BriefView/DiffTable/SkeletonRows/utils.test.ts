import { describe, expect, it } from "vitest";

import { countLineDigits } from "./utils";

describe("countLineDigits", () => {
  it("counts the digits of the last line the slice reaches", () => {
    const ranges = {
      addedRanges: [{ start: 990, end: 998 }],
      removedRanges: [{ start: 12, end: 14 }],
    };

    expect(countLineDigits(ranges)).toBe(4);
  });

  it("draws two digits at the least", () => {
    expect(countLineDigits({ addedRanges: [], removedRanges: [] })).toBe(2);
  });
});
