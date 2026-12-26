import { fileURLToPath } from "node:url";

import { expect, it } from "vitest";

import {
  compileStylesheet,
  parseCompiledRules,
  readDeclarations,
} from "@web/test/compiled-css";

const STYLESHEET = fileURLToPath(
  new URL("./FileGroups.module.scss", import.meta.url),
);
const rules = parseCompiledRules(compileStylesheet(STYLESHEET));

it("keeps the group links on one row that scrolls to the last", () => {
  const groups = readDeclarations(rules, ".groups");

  expect(groups.get("block-size")).toBe("1.5rem");
  expect(groups.get("white-space")).toBe("nowrap");
  expect(groups.get("overflow")).toBe("auto hidden");
});
