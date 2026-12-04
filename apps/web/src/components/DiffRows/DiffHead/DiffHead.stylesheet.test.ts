import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import {
  compileStylesheet,
  parseCompiledRules,
  readDeclarations,
} from "@web/test/compiled-css";

const SHEET = fileURLToPath(new URL("./DiffHead.module.scss", import.meta.url));

function readCodeWidth(selector: string): string | undefined {
  const rules = parseCompiledRules(compileStylesheet(SHEET));
  return readDeclarations(rules, selector).get("inline-size");
}

describe("the split table's code columns", () => {
  it("halve what the two number columns leave", () => {
    expect(readCodeWidth(".code")).toBe(
      "calc((100% - 2 * var(--diff-number-w)) / 2)",
    );
  });

  it("give up the marks' two columns as well beside them", () => {
    expect(readCodeWidth(".code[data-beside-rail]")).toBe(
      "calc((100% - 2 * var(--diff-gutter-w) - 2 * var(--diff-number-w)) / 2)",
    );
  });
});
