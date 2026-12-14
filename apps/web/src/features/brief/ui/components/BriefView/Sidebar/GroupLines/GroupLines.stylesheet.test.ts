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

    expect(line.get("inset-inline")).toBe("0");
    expect(line.get("margin-inline")).toBe("auto");
  });

  it("centres the thread mark between equal line segments", () => {
    const mark = readDeclarations(rules, ".threads");

    expect(mark.get("inset-inline")).toBe("0");
    expect(mark.get("margin-inline")).toBe("auto");
  });
});
