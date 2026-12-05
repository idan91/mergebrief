import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import {
  compileStylesheet,
  parseCompiledRules,
  readDeclarations,
} from "@web/test/compiled-css";

const file = fileURLToPath(new URL("./FileTree.module.scss", import.meta.url));
const rules = parseCompiledRules(compileStylesheet(file));
const row = readDeclarations(rules, ".row");
const currentBar = readDeclarations(rules, ".row[aria-current=true]::before");

describe("FileTree stylesheet", () => {
  it("draws an edge bar on the current row, so fill is not its only sign", () => {
    expect(currentBar.get("content")).toBe('""');
    expect(currentBar.get("inline-size")).toBe("3px");
    expect(currentBar.get("inset-inline-start")).toBe("0");
    expect(currentBar.get("background")).toBe("var(--color-text-1)");
  });

  it("anchors the bar to its row", () => {
    expect(row.get("position")).toBe("relative");
    expect(currentBar.get("position")).toBe("absolute");
  });
});
