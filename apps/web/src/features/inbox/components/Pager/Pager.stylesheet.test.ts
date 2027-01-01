import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import {
  compileStylesheet,
  parseCompiledRules,
  readDeclarations,
} from "@web/test/compiled-css";

const SHEET = fileURLToPath(new URL("./Pager.module.scss", import.meta.url));
const rules = parseCompiledRules(compileStylesheet(SHEET));

describe("Pager stylesheet", () => {
  it("steps a pressed page square from the hover fill to the pressed one", () => {
    const pressed = readDeclarations(
      rules,
      ".page:active:not([aria-disabled=true])",
    );

    expect(pressed.get("background")).toBe("var(--color-surface-3)");
  });
});
