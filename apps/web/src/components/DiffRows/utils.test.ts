// @vitest-environment jsdom
import { describe, expect, it } from "vitest";

import { appI18n } from "@web/i18n/I18nProvider";
import type { DiffLine } from "@web/utils/diffTokens/types";
import { DiffViews } from "./types";
import {
  buildCodeIndentStyle,
  buildLineStopLabel,
  countIndentColumns,
  findRowByLine,
  flipDiffView,
  hasPairedSides,
  readCellLine,
} from "./utils";

const ctx: DiffLine = { kind: "ctx", content: "a", oldLine: 1, newLine: 1 };
const add: DiffLine = { kind: "add", content: "b", newLine: 2 };
const del: DiffLine = { kind: "del", content: "c", oldLine: 2 };

describe("hasPairedSides", () => {
  it("pairs only a diff with both additions and deletions", () => {
    expect(hasPairedSides([ctx, del, add])).toBe(true);
    expect(hasPairedSides([ctx, add])).toBe(false);
    expect(hasPairedSides([ctx, del])).toBe(false);
    expect(hasPairedSides([ctx])).toBe(false);
  });
});

describe("buildLineStopLabel", () => {
  it("names a line by its kind, its number and its code", () => {
    expect(buildLineStopLabel(appI18n.t, add)).toBe("Added line 2: b");
    expect(buildLineStopLabel(appI18n.t, del)).toBe("Removed line 2: c");
    expect(buildLineStopLabel(appI18n.t, ctx)).toBe("Unchanged line 1: a");
  });

  it("names a split cell by its own side's number", () => {
    const moved: DiffLine = { ...ctx, oldLine: 4, newLine: 9 };

    expect(buildLineStopLabel(appI18n.t, moved)).toBe("Unchanged line 9: a");
    expect(buildLineStopLabel(appI18n.t, moved, "old")).toBe(
      "Unchanged line 4: a",
    );
    expect(buildLineStopLabel(appI18n.t, moved, "new")).toBe(
      "Unchanged line 9: a",
    );
  });

  it("leaves a row that is no line stop unnamed", () => {
    const hunk: DiffLine = { kind: "hunk", content: "@@ -1,2 +1,2 @@" };

    expect(buildLineStopLabel(appI18n.t, hunk)).toBeUndefined();
  });

  it("keeps code that looks like markup as written", () => {
    const markup: DiffLine = { kind: "add", content: "<b>&</b>", newLine: 3 };

    expect(buildLineStopLabel(appI18n.t, markup)).toBe(
      "Added line 3: <b>&</b>",
    );
  });
});

describe("flipDiffView", () => {
  it("leads from unified to split and back", () => {
    expect(flipDiffView(DiffViews.UNIFIED)).toBe(DiffViews.SPLIT);
    expect(flipDiffView(DiffViews.SPLIT)).toBe(DiffViews.UNIFIED);
  });
});

describe("readCellLine", () => {
  it("reads a removed line off its old-side number", () => {
    const cell = document.createElement("td");
    cell.setAttribute("data-line-old", "12");

    expect(readCellLine(cell)).toEqual({ side: "old", line: 12 });
  });

  it("reads an added line off its new-side number", () => {
    const cell = document.createElement("td");
    cell.setAttribute("data-line-new", "7");

    expect(readCellLine(cell)).toEqual({ side: "new", line: 7 });
  });

  it("reads nothing off a cell that shows no line", () => {
    expect(readCellLine(document.createElement("td"))).toBeUndefined();
  });
});

describe("countIndentColumns", () => {
  it("counts leading spaces and runs a tab to the next tab stop", () => {
    expect(countIndentColumns("    return value;")).toBe(4);
    expect(countIndentColumns("\treturn value;")).toBe(8);
    expect(countIndentColumns("  \t  value")).toBe(10);
    expect(countIndentColumns("value  ")).toBe(0);
    expect(countIndentColumns("   ")).toBe(3);
  });

  it("writes no indent property for an unindented line", () => {
    expect(buildCodeIndentStyle("value")).toBeUndefined();
    expect(buildCodeIndentStyle("  value")).toEqual({ "--code-indent": 2 });
  });
});

describe("findRowByLine", () => {
  function mount(html: string): HTMLElement {
    const root = document.createElement("div");
    root.innerHTML = html;
    return root;
  }

  it("finds the unified row whose number cell on the side matches", () => {
    const root = mount(
      '<table><tbody><tr id="a"><td data-line-old="13">13</td><td data-line-new="10">10</td></tr>' +
        '<tr id="b"><td data-line-old="14">14</td><td></td></tr></tbody></table>',
    );

    expect(findRowByLine(root, "new", 10)?.id).toBe("a");
    expect(findRowByLine(root, "old", 14)?.id).toBe("b");
    expect(findRowByLine(root, "new", 14)).toBeNull();
  });

  it("skips a nested table, a suggestion preview inside a comment", () => {
    const root = mount(
      '<table><tbody><tr id="a"><td data-line-old="8">8</td><td data-line-new="9">9</td></tr>' +
        '<tr><td><table><tbody><tr id="preview"><td></td><td data-line-new="11">11</td></tr></tbody></table></td></tr>' +
        '<tr id="b"><td data-line-old="10">10</td><td data-line-new="11">11</td></tr></tbody></table>',
    );

    expect(findRowByLine(root, "new", 11)?.id).toBe("b");
  });

  it("finds the split cell on the side, the pair's row is not the target", () => {
    const root = mount(
      '<table><tbody><tr><td data-line-old="14">14</td><td id="l" data-line-stop="left" tabindex="-1"></td>' +
        '<td data-line-new="11">11</td><td id="r" data-line-stop="right" tabindex="0"></td></tr></tbody></table>',
    );

    expect(findRowByLine(root, "new", 11)?.id).toBe("r");
    expect(findRowByLine(root, "old", 14)?.id).toBe("l");
  });
});
