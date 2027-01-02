import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import {
  compileStylesheet,
  parseCompiledRules,
  readDeclarations,
} from "@web/test/compiled-css";
import { SMALL_MOBILE_BREAKPOINT_PX } from "@web/hooks/useMobileViewport";

const NARROW = `(width < ${String(SMALL_MOBILE_BREAKPOINT_PX)}px)`;
const WIDE = `(width >= ${String(SMALL_MOBILE_BREAKPOINT_PX)}px)`;

const CONTROLS_STYLESHEET = fileURLToPath(
  new URL("./Controls.module.scss", import.meta.url),
);
const rules = parseCompiledRules(compileStylesheet(CONTROLS_STYLESHEET));

describe("Controls stylesheet while hydrating", () => {
  it("hides the filter row under the small mobile breakpoint", () => {
    const filters = readDeclarations(
      rules,
      ".controls[data-hydrating] .filters",
      NARROW,
    );

    expect(filters.get("display")).toBe("none");
  });

  it("hides the Filters button from the small mobile breakpoint up", () => {
    const collapsed = readDeclarations(
      rules,
      ".controls[data-hydrating] .collapsed",
      WIDE,
    );

    expect(collapsed.get("display")).toBe("none");
  });

  it("hides neither once the controls have hydrated", () => {
    expect(readDeclarations(rules, ".collapsed").get("display")).toBe(
      "contents",
    );
    expect(readDeclarations(rules, ".filters", NARROW).has("display")).toBe(
      false,
    );
  });
});
