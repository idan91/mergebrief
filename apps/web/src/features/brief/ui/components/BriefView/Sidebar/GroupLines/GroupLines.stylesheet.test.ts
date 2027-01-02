import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import {
  compileStylesheet,
  FORCED_COLORS_MEDIA,
  parseCompiledRules,
  readDeclarations,
} from "@web/test/compiled-css";

const STYLESHEET = fileURLToPath(
  new URL("./GroupLines.module.scss", import.meta.url),
);
const rules = parseCompiledRules(compileStylesheet(STYLESHEET));

describe("GroupLines stylesheet", () => {
  it("centres each line on its button, so on the rail", () => {
    const line = readDeclarations(rules, ".line::before");

    expect(line.get("inset-inline")).toBe("0");
    expect(line.get("margin-inline")).toBe("auto");
  });

  it("draws a resting line at full strength in the control edge colour", () => {
    const line = readDeclarations(rules, ".line::before");

    expect(line.get("background")).toBe("var(--color-control-edge)");
    expect(line.has("opacity")).toBe(false);
    expect(
      readDeclarations(rules, ".line::before", FORCED_COLORS_MEDIA).get(
        "opacity",
      ),
    ).toBe("0.45");
  });

  it("centres the thread mark between equal line segments", () => {
    const mark = readDeclarations(rules, ".threads");

    expect(mark.get("inset-inline")).toBe("0");
    expect(mark.get("margin-inline")).toBe("auto");
  });
});
