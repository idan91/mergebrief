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
const splitRules = readRules("../SplitBar/SplitBar.module.scss");

describe("StatsCard stylesheet", () => {
  it("shares spare height between sections", () => {
    const split = readDeclarations(cardRules, ".card > section");

    expect(split.get("flex")).toBe("auto");
    expect(split.get("padding-block")).toBe("var(--space-5)");
  });

  it("sets no height of its own, so the masthead grid decides it", () => {
    for (const selector of [".card", ".section", ".card > section"]) {
      const declarations = readDeclarations(cardRules, selector);
      expect(declarations.has("block-size")).toBe(false);
      expect(declarations.has("height")).toBe(false);
      expect(declarations.has("align-self")).toBe(false);
    }
  });

  it("keeps a single meter above a wrapping legend", () => {
    expect(readDeclarations(splitRules, ".meter").get("block-size")).toBe(
      "6px",
    );
    expect(readDeclarations(splitRules, ".legend").get("flex-wrap")).toBe(
      "wrap",
    );
  });
});
