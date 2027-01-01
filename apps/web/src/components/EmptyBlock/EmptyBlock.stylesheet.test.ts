import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

import {
  compileStylesheet,
  parseCompiledRules,
  readDeclarations,
} from "@web/test/compiled-css";

const STYLESHEET = fileURLToPath(
  new URL("./EmptyBlock.module.scss", import.meta.url),
);

describe("EmptyBlock", () => {
  const rules = parseCompiledRules(compileStylesheet(STYLESHEET));

  it("prints its detail at the size a state line takes inside a region", () => {
    const detail = readDeclarations(rules, ".detail");

    expect(detail.get("font-size")).toBe("var(--font-size-2)");
  });
});
