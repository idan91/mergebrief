import { fileURLToPath } from "node:url";

import { expect, it } from "vitest";

import {
  compileStylesheet,
  parseCompiledRules,
  readDeclarations,
} from "@web/test/compiled-css";

const STYLESHEET = fileURLToPath(
  new URL("./ChunkStrip.module.scss", import.meta.url),
);
const rules = parseCompiledRules(compileStylesheet(STYLESHEET));

it("steps a mark from the control edge through hover to the current one", () => {
  const read = (selector: string, media?: string) =>
    readDeclarations(rules, selector, media).get("background");

  expect(read(".mark::before")).toBe("var(--color-control-edge)");
  expect(read(".mark[data-state=peek]::before")).toBe("var(--color-text-2)");
  expect(read(".mark:hover::before", "(hover: hover)")).toBe(
    "var(--color-text-2)",
  );
  expect(read(".mark[aria-current=true]::before")).toBe("var(--color-text-1)");
});
