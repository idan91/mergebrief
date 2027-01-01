import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import {
  compileStylesheet,
  parseCompiledRules,
  readDeclarations,
} from "@web/test/compiled-css";

const HOVER = "(hover: hover)";
const GHOSTS =
  ".button[data-variant=ghost], .button[data-variant=ghost-danger]";
const ENABLED_HOVER = ":not([aria-disabled=true]):hover";

const BUTTON_STYLESHEET = fileURLToPath(
  new URL("./Button.module.scss", import.meta.url),
);
const rules = parseCompiledRules(compileStylesheet(BUTTON_STYLESHEET));

describe("Button stylesheet ghost variants", () => {
  it("keeps unavailable controls filled and muted without dimming focus", () => {
    const disabled = readDeclarations(rules, ".button[aria-disabled=true]");

    expect(disabled.get("background")).toBe("var(--color-surface-2)");
    expect(disabled.get("color")).toBe("var(--color-text-3)");
    expect(disabled.has("opacity")).toBe(false);
  });

  it("rests with no edge or fill, in Text 2", () => {
    const ghost = readDeclarations(rules, GHOSTS);

    expect(ghost.get("border-color")).toBe("transparent");
    expect(ghost.get("color")).toBe("var(--color-text-2)");
    expect(ghost.get("font-weight")).toBe("500");
    expect(ghost.has("background")).toBe(false);
  });

  it("keeps the same control corner for small and ghost buttons", () => {
    const button = readDeclarations(rules, ".button");
    const small = readDeclarations(rules, ".button[data-size=sm]");
    const ghosts = readDeclarations(rules, GHOSTS);

    expect(button.get("border-radius")).toBe("var(--radius-md)");
    expect(small.has("border-radius")).toBe(false);
    expect(ghosts.has("border-radius")).toBe(false);
  });

  it("steps to Surface 3 under the pointer", () => {
    const hover = readDeclarations(
      rules,
      `.button[data-variant=ghost]${ENABLED_HOVER}, .button[data-variant=ghost-danger]${ENABLED_HOVER}`,
      HOVER,
    );

    expect(hover.get("background")).toBe("var(--color-surface-3)");
    expect(hover.get("border-color")).toBe("transparent");
  });

  it("lifts the danger label to the hover red over its tint", () => {
    const rest = readDeclarations(rules, ".button[data-variant=danger]");
    const hover = readDeclarations(
      rules,
      `.button[data-variant=danger]${ENABLED_HOVER}`,
      HOVER,
    );

    expect(rest.get("color")).toBe("var(--color-negative)");
    expect(hover.get("color")).toBe("var(--color-negative-hover)");
    expect(hover.get("background")).toBe("var(--color-negative-tint-medium)");
  });

  it("draws the danger ghost in negative ink with a negative tint", () => {
    const rest = readDeclarations(rules, ".button[data-variant=ghost-danger]");
    const hover = readDeclarations(
      rules,
      `.button[data-variant=ghost-danger]${ENABLED_HOVER}`,
      HOVER,
    );

    expect(rest.get("color")).toBe("var(--color-negative)");
    expect(hover.get("color")).toBe("var(--color-negative-hover)");
    expect(hover.get("background")).toBe("var(--color-negative-tint-faint)");
  });
});
