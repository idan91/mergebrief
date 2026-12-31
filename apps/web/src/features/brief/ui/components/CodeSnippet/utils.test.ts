import { DiffSides } from "types/comments";
import { PassageKinds, type ExplanationPassage } from "types/explanation";
import { DiffLineKinds } from "types/diff-lines";
import { describe, expect, it } from "vitest";

import {
  buildPassageRows,
  formatRange,
  getSnippetTokenKey,
  trimSharedIndent,
} from "./utils";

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

describe("buildPassageRows", () => {
  it.each(["    ", "\t"])(
    "preserves indentation changes across separately displayed sides with %j",
    (indent) => {
      const before = buildPassageRows({
        ...passage,
        side: DiffSides.OLD,
        lines: [indent + "save()"],
        preserveIndent: true,
      });
      const after = buildPassageRows({
        ...passage,
        lines: [indent + indent + "save()"],
        preserveIndent: true,
      });
      expect(before[0]?.content).toBe(indent + "save()");
      expect(after[0]?.content).toBe(indent + indent + "save()");
    },
  );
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

it("keeps long citations intact without requesting syntax tokens", () => {
  const text = "value,".repeat(1_000);
  const rows = buildPassageRows({ ...passage, lines: [text] });
  expect(rows[0]?.content).toBe(text);
  expect(getSnippetTokenKey(passage.path, rows)).toBeUndefined();
  expect(
    getSnippetTokenKey(passage.path, buildPassageRows(passage)),
  ).toBeTruthy();
});
