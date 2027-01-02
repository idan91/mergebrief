import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import {
  compileStylesheet,
  parseCompiledRules,
  readDeclarations,
  type CompiledRule,
} from "@web/test/compiled-css";

const SHEET = fileURLToPath(
  new URL("StorySplitter.module.scss", import.meta.url),
);
const HOVERING = "(hover: hover)";

/** Every selector that brings the hidden step buttons back. */
function listShownSelectors(rules: readonly CompiledRule[]): string[] {
  const shown = rules.filter(
    (rule) =>
      rule.media === HOVERING && rule.declarations.get("opacity") === "1",
  );
  return shown
    .flatMap((rule) => rule.selectors)
    .filter((selector) => selector.endsWith(".stepButtons"));
}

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
    const shown = listShownSelectors(rules);

    expect(shown).toContain(".splitter:hover + .steps .stepButtons");
    expect(shown).toContain(".steps:hover .stepButtons");
  });

  it("keeps them shown while one of them holds focus", () => {
    expect(listShownSelectors(rules)).toContain(
      ".steps:focus-within .stepButtons",
    );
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
