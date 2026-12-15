import { describe, expect, it } from "vitest";

import { fitsSplitList } from "./utils";

describe("fitsSplitList", () => {
  const rows = [20, 20, 20, 20];
  const gap = 12;
  const sections = 3;

  it("makes the same decision before and after the legend reflows", () => {
    expect(fitsSplitList(44, 16, sections, rows, gap, false)).toBe(true);
    expect(fitsSplitList(116, 4, sections, rows, gap, true)).toBe(true);
    expect(fitsSplitList(44, 13, sections, rows, gap, false)).toBe(false);
    expect(fitsSplitList(116, 1, sections, rows, gap, true)).toBe(false);
  });

  it("holds the list across subpixel rounding", () => {
    expect(fitsSplitList(44, 14, sections, rows, gap, false)).toBe(true);
    expect(fitsSplitList(116, 1.98, sections, rows, gap, true)).toBe(true);
  });

  it("releases a shrinking card and accounts for taller rows", () => {
    expect(fitsSplitList(116, 0, sections, rows, gap, true)).toBe(false);
    expect(fitsSplitList(44, 16, sections, [40, 20, 20, 20], gap, false)).toBe(
      false,
    );
  });
});
