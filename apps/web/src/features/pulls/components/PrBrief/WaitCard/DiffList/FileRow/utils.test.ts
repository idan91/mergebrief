import { describe, expect, it } from "vitest";

import { isRowPinned } from "./utils";

describe("isRowPinned", () => {
  it("reads a row drawn below the top of its file as pinned", () => {
    expect(isRowPinned({ fileTop: -640, rowTop: 52 })).toBe(true);
  });

  it("reads a row at the top of its file as not pinned", () => {
    expect(isRowPinned({ fileTop: 300, rowTop: 300 })).toBe(false);
  });

  it("allows the row a sub-pixel offset from its file", () => {
    expect(isRowPinned({ fileTop: 299.6, rowTop: 300 })).toBe(false);
  });
});
