import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import {
  compileStylesheet,
  parseCompiledRules,
  readDeclarations,
} from "@web/test/compiled-css";

const SHEET = fileURLToPath(new URL("./Chip.module.scss", import.meta.url));
const rules = parseCompiledRules(compileStylesheet(SHEET));

describe("Chip stylesheet", () => {
  it("steps a pressed chip's fill past its hover, on the button alone", () => {
    const hovered = readDeclarations(
      rules,
      ".chip:is(button):where(:not([aria-disabled=true])):hover",
      "(hover: hover)",
    );
    const pressed = readDeclarations(
      rules,
      ".chip:is(button):where(:not([aria-disabled=true])):active",
    );

    expect(hovered.get("background")).toBe(
      "color-mix(in srgb, var(--color-text-1) 11%, transparent)",
    );
    expect(pressed.get("background")).toBe(
      "color-mix(in srgb, var(--color-text-1) 16%, transparent)",
    );
  });

  it("keeps a pressed warning chip on its own colour", () => {
    const pressed = readDeclarations(
      rules,
      ".chip[data-tone=warning]:is(button):where(:not([aria-disabled=true])):active",
    );

    expect(pressed.get("background")).toBe("var(--color-warning-tint-strong)");
  });
});
