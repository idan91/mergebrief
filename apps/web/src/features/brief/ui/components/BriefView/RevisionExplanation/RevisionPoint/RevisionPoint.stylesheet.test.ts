import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import {
  compileStylesheet,
  parseCompiledRules,
  readDeclarations,
} from "@web/test/compiled-css";

const POINT_STYLESHEET = fileURLToPath(
  new URL("./RevisionPoint.module.scss", import.meta.url),
);
const rules = parseCompiledRules(compileStylesheet(POINT_STYLESHEET));

describe("RevisionPoint stylesheet", () => {
  it("sets what a revision changed at title size and regular weight", () => {
    const text = readDeclarations(rules, ".point h2, .point h3");

    expect(text.get("font-size")).toBe("var(--font-size-4)");
    expect(text.get("font-weight")).toBe("400");
  });
});
