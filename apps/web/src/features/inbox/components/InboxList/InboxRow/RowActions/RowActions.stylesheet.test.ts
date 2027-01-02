import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import {
  compileStylesheet,
  parseCompiledRules,
  readDeclarations,
} from "@web/test/compiled-css";

const SHEET = fileURLToPath(
  new URL("./RowActions.module.scss", import.meta.url),
);
const rules = parseCompiledRules(compileStylesheet(SHEET));

describe("RowActions stylesheet", () => {
  it("steps the pressed GitHub link past its hover fill", () => {
    const pressed = readDeclarations(rules, ".link:active");

    expect(pressed.get("background")).toBe("var(--color-line-strong)");
  });
});
