import { describe, expect, it } from "vitest";

import { measureChangeShare } from "./utils";

describe("measureChangeShare", () => {
  it("fills the track for the largest change", () => {
    expect(measureChangeShare(400, 400)).toBe(1);
  });

  it("gives a quarter of the largest change half the track", () => {
    expect(measureChangeShare(100, 400)).toBe(0.5);
  });

  it("keeps a sliver for a one-line change beside a huge one", () => {
    expect(measureChangeShare(1, 10_000)).toBe(0.06);
  });
});
