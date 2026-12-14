import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";

import {
  compileStylesheet,
  parseCompiledRules,
  readDeclarations,
} from "@web/test/compiled-css";

it("lets the review body shrink so long inline code scrolls locally", () => {
  const file = fileURLToPath(
    new URL("./ReviewSummaries.module.scss", import.meta.url),
  );
  const rules = parseCompiledRules(compileStylesheet(file));
  expect(readDeclarations(rules, ".body").get("min-inline-size")).toBe("0");
});
