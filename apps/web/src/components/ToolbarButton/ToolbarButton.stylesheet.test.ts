import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import {
  compileStylesheet,
  parseCompiledRules,
  readDeclarations,
} from "@web/test/compiled-css";

const OUTLINED = ".toolbarButton:where([data-variant=outlined])";
const TABLET = "(width <= 1120px)";

const STYLESHEET = fileURLToPath(
  new URL("./ToolbarButton.module.scss", import.meta.url),
);
const rules = parseCompiledRules(compileStylesheet(STYLESHEET));

describe("ToolbarButton stylesheet outlined variant", () => {
  it("keeps the base edge at rest, in soft ink on the 32px box", () => {
    const outlined = readDeclarations(rules, OUTLINED);
    const base = readDeclarations(rules, ".toolbarButton");

    expect(outlined.has("border-color")).toBe(false);
    expect(base.get("border")).toBe("1px solid var(--color-line-strong)");
    expect(outlined.get("color")).toBe("var(--color-text-soft)");
    expect(outlined.get("min-block-size")).toBe("2rem");
  });

  it("tightens its inline padding at tablet width and under", () => {
    const narrow = readDeclarations(rules, OUTLINED, TABLET);

    expect(narrow.get("padding-inline")).toBe("var(--space-3)");
  });

  it("marks an open disclosure with the accent edge", () => {
    const expanded = readDeclarations(
      rules,
      ".toolbarButton[data-variant=outlined][aria-expanded=true]",
    );

    expect(expanded.get("border-color")).toBe("var(--color-accent-edge)");
  });

  it("leaves pressed and mixed to the shared accent and dashed states", () => {
    const pressed = readDeclarations(
      rules,
      ".toolbarButton[aria-pressed=true], .toolbarButton[data-state=active]",
    );
    const mixed = readDeclarations(rules, ".toolbarButton[aria-pressed=mixed]");

    expect(pressed.get("background")).toBe("var(--color-accent-tint-subtle)");
    expect(mixed.get("border-style")).toBe("dashed");
  });
});
