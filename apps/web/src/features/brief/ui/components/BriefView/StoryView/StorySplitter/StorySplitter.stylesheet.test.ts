import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import {
  compileStylesheet,
  parseCompiledRules,
  readDeclarations,
} from "@web/test/compiled-css";

const SHEET = fileURLToPath(
  new URL("StorySplitter.module.scss", import.meta.url),
);
const HOVERING = "(hover: hover)";

describe("StorySplitter stylesheet", () => {
  const rules = parseCompiledRules(compileStylesheet(SHEET));

  it("hides the step buttons only where a pointer can hover to them", () => {
    const hidden = rules.filter(
      (rule) => rule.declarations.get("opacity") === "0",
    );

    expect(hidden.map((rule) => [rule.media, rule.selectors])).toEqual([
      [HOVERING, [".stepButtons"]],
    ]);
  });

  it("shows them while the pointer is on the handle or on the buttons", () => {
    const shown = rules.filter(
      (rule) =>
        rule.media === HOVERING &&
        rule.declarations.get("opacity") === "1" &&
        rule.selectors.some((selector) => selector.endsWith(".stepButtons")),
    );

    expect(shown.map((rule) => rule.selectors)).toEqual([
      [".splitter:hover + .steps .stepButtons", ".steps:hover .stepButtons"],
    ]);
  });

  it("lets a press through the buttons' lane to the handle under it", () => {
    expect(readDeclarations(rules, ".steps").get("pointer-events")).toBe(
      "none",
    );
    expect(readDeclarations(rules, ".stepButtons").get("pointer-events")).toBe(
      "auto",
    );
  });
});
