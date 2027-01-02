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
  it("anchors the bar to its row", () => {
    expect(row.get("position")).toBe("relative");
    expect(currentBar.get("position")).toBe("absolute");
  });
});
