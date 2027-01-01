import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import {
  compileStylesheet,
  parseCompiledRules,
  readDeclarations,
} from "@web/test/compiled-css";

const SUMMARY_STYLESHEET = fileURLToPath(
  new URL("./RevisionSummary.module.scss", import.meta.url),
);
const rules = parseCompiledRules(compileStylesheet(SUMMARY_STYLESHEET));

describe("RevisionSummary stylesheet", () => {
  it("steps the row's fill under the pointer and again on press", () => {
    const rest = readDeclarations(rules, ".summary");
    const hover = readDeclarations(rules, ".summary:hover", "(hover: hover)");
    const press = readDeclarations(rules, ".summary:active");

    expect(rest.has("background")).toBe(false);
    expect(hover.get("background")).toBe("var(--color-surface-2)");
    expect(press.get("background")).toBe("var(--color-surface-3)");
  });

  it("widens the fill without moving the words", () => {
    const rest = readDeclarations(rules, ".summary");

    expect(rest.get("margin-inline")).toBe("calc(-1 * var(--space-3))");
    expect(rest.get("padding")).toBe("var(--space-4) var(--space-3)");
  });
});
