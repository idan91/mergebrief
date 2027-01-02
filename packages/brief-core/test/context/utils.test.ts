import { describe, expect, it, vi } from "vitest";
import {
  createPatternFinder,
  truncateToCodeUnits,
} from "../../src/context/utils";

const EMOJI = "\u{1F600}";

describe("truncateToCodeUnits", () => {
  it("keeps text at or under the cap whole", () => {
    expect(truncateToCodeUnits(`ab${EMOJI}`, 4)).toBe(`ab${EMOJI}`);
    expect(truncateToCodeUnits("ab", 5)).toBe("ab");
  });

  it("cuts plain text at the cap", () => {
    expect(truncateToCodeUnits("abcdef", 3)).toBe("abc");
  });

  it("keeps a surrogate pair that ends exactly at the cap", () => {
    expect(truncateToCodeUnits(`ab${EMOJI}cd`, 4)).toBe(`ab${EMOJI}`);
  });

  it("steps back before a surrogate pair the cap would split", () => {
    const cut = truncateToCodeUnits(`ab${EMOJI}cd`, 3);

    expect(cut).toBe("ab");
    expect(cut.isWellFormed()).toBe(true);
  });

  it("returns nothing for a cap of zero or less", () => {
    expect(truncateToCodeUnits("abc", 0)).toBe("");
    expect(truncateToCodeUnits("abc", -2)).toBe("");
  });
});

describe("createPatternFinder", () => {
  it("searches once per hit and once for the final miss", () => {
    const pattern = /X/g;
    const search = vi.spyOn(pattern, "exec");
    const find = createPatternFinder(pattern, "..X..X..");

    const found = Array.from({ length: 8 }, (_unused, from) => find(from));

    expect(found).toEqual([2, 2, 2, 5, 5, 5, -1, -1]);
    expect(search).toHaveBeenCalledTimes(3);
  });
});
