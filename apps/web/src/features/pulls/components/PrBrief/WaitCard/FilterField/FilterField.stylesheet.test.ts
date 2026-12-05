import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import { compileStylesheet, parseCompiledRules } from "@web/test/compiled-css";

const SHEET = fileURLToPath(
  new URL("./FilterField.module.scss", import.meta.url),
);

function readFocusedFillSelectors(): string[] {
  return parseCompiledRules(compileStylesheet(SHEET))
    .filter((rule) => rule.declarations.has("background"))
    .map((rule) => rule.selectors.join(", "))
    .filter((selector) => selector.includes(":focus-visible"));
}

describe("FilterField stylesheet", () => {
  it("gives the focused fill to the usable field alone", () => {
    expect(readFocusedFillSelectors()).toEqual([
      ".field:has(input:focus-visible:not([aria-disabled=true]))",
    ]);
  });
});
