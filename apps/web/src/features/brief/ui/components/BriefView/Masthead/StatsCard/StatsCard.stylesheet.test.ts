import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import {
  compileStylesheet,
  parseCompiledRules,
  readDeclarations,
} from "@web/test/compiled-css";

function readRules(relative: string) {
  return parseCompiledRules(
    compileStylesheet(fileURLToPath(new URL(relative, import.meta.url))),
  );
}

const cardRules = readRules("./StatsCard.module.scss");
const splitRules = readRules("./SplitRows/SplitRows.module.scss");

describe("StatsCard stylesheet", () => {
  it("lets the Split section fill the stretched card, 24px above its edge", () => {
    const split = readDeclarations(cardRules, ".split");

    expect(split.get("flex")).toBe("auto");
    expect(split.get("padding-block")).toBe("var(--space-6)");
  });

  it("sets no height of its own, so the masthead grid decides it", () => {
    for (const selector of [".card", ".section", ".split"]) {
      const declarations = readDeclarations(cardRules, selector);
      expect(declarations.has("block-size")).toBe(false);
      expect(declarations.has("height")).toBe(false);
      expect(declarations.has("align-self")).toBe(false);
    }
  });

  it("spreads the rows over the section with the gap as their floor", () => {
    const rows = readDeclarations(splitRules, ".rows");

    expect(rows.get("flex")).toBe("auto");
    expect(rows.get("justify-content")).toBe("space-between");
    expect(rows.get("gap")).toBe("var(--space-4)");
  });

  it("puts the name and the share above a full-width 6px bar", () => {
    const row = readDeclarations(splitRules, ".row");
    const bar = readDeclarations(splitRules, ".bar");

    expect(row.get("grid-template-columns")).toBe("minmax(0, 1fr) auto");
    expect(bar.get("grid-row")).toBe("2");
    expect(bar.get("grid-column")).toBe("1/-1");
    expect(bar.get("block-size")).toBe("6px");
  });
});
