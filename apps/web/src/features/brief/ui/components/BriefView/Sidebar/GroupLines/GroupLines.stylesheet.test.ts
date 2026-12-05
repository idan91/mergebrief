import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import {
  compileStylesheet,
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

    expect(line.get("inset-inline-start")).toBe("50%");
    expect(line.get("transform")).toBe("translate(-50%, -50%)");
  });

  it("hangs the thread mark off the centre, clear of the line", () => {
    const mark = readDeclarations(rules, ".threads");

    expect(mark.get("inset-inline-end")).toBe("calc(50% + 12px)");
    expect(mark.has("inset-inline-start")).toBe(false);
  });
});
