import { describe, expect, it } from "vitest";

import { countRangeLines } from "./line-ranges";

describe("countRangeLines", () => {
  it("sums inclusive ranges", () => {
    expect(
      countRangeLines([
        { start: 3, end: 5 },
        { start: 9, end: 9 },
      ]),
    ).toBe(4);
  });
});
