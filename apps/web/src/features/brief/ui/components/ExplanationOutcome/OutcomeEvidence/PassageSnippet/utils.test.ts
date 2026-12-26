import { DiffSides } from "types/comments";
import { PassageKinds, type ExplanationPassage } from "types/explanation";
import { DiffLineKinds } from "types/diff-lines";
import { describe, expect, it } from "vitest";

import { buildPassageRows, formatRange, trimSharedIndent } from "./utils";

const passage: ExplanationPassage = {
  kind: PassageKinds.CODE,
  path: "src/menu.ts",
  ref: "ab12cd34",
  side: DiffSides.NEW,
  hunk: 1,
  startId: 1,
  endId: 2,
  startLine: 8,
  endLine: 9,
  lines: ["  open();", "    close();"],
};

describe("trimSharedIndent", () => {
  it("drops only the indentation every line shares", () => {
    expect(
      trimSharedIndent(["    if (a) {", "", "      b();", "    }"]),
    ).toEqual(["if (a) {", "", "  b();", "}"]);
  });

  it("keeps lines that mix tabs and spaces apart", () => {
    expect(trimSharedIndent(["\t\ta", "\t  b"])).toEqual(["\ta", "  b"]);
    expect(trimSharedIndent(["\ta", "  b"])).toEqual(["\ta", "  b"]);
  });

  it("leaves an empty passage empty", () => {
    expect(trimSharedIndent(["   ", ""])).toEqual(["   ", ""]);
  });
});

describe("buildPassageRows", () => {
  it("numbers the rows on the passage's own side", () => {
    expect(buildPassageRows(passage)).toEqual([
      { kind: DiffLineKinds.ADD, content: "open();", newLine: 8 },
      { kind: DiffLineKinds.ADD, content: "  close();", newLine: 9 },
    ]);
    const [removed] = buildPassageRows({ ...passage, side: DiffSides.OLD });
    expect(removed).toEqual({
      kind: DiffLineKinds.DEL,
      content: "open();",
      oldLine: 8,
    });
  });
});

describe("formatRange", () => {
  it("names one line once", () => {
    expect(formatRange(37, 38)).toBe("37–38");
    expect(formatRange(37, 37)).toBe("37");
  });
});
