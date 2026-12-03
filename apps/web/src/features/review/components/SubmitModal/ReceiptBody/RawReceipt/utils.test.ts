import { describe, expect, it } from "vitest";

import { keyReceiptLines } from "./utils";

describe("keyReceiptLines", () => {
  it("keeps every line in order beside its key", () => {
    const keyed = keyReceiptLines(["Review", { file: "src/a.ts" }]);

    expect(keyed.map((entry) => entry.line)).toEqual([
      "Review",
      { file: "src/a.ts" },
    ]);
  });

  it("gives a repeated line a key of its own", () => {
    const keys = keyReceiptLines(["", "Review", ""]).map((entry) => entry.key);

    expect(new Set(keys).size).toBe(3);
  });

  it("tells a file line from a text line with the same words", () => {
    const keys = keyReceiptLines(["src/a.ts", { file: "src/a.ts" }]).map(
      (entry) => entry.key,
    );

    expect(new Set(keys).size).toBe(2);
  });

  it("keeps a line's key when a line is added above it", () => {
    const before = keyReceiptLines(["Review"]);
    const after = keyReceiptLines(["Summary", "Review"]);

    expect(after[1]?.key).toBe(before[0]?.key);
  });
});
