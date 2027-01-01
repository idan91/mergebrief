import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

import {
  compileStylesheet,
  parseCompiledRules,
  readDeclarations,
} from "@web/test/compiled-css";

const STYLESHEET = fileURLToPath(
  new URL("./FailureBlock.module.scss", import.meta.url),
);

describe("FailureBlock", () => {
  const rules = parseCompiledRules(compileStylesheet(STYLESHEET));

  it("prints its detail a size down inside a region", () => {
    const onPage = readDeclarations(rules, "[data-scale=page] > .detail");
    const inRegion = readDeclarations(rules, "[data-scale=region] > .detail");

    expect(onPage.get("font-size")).toBe("var(--font-size-3)");
    expect(inRegion.get("font-size")).toBe("var(--font-size-2)");
  });
});
