import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import {
  compileStylesheet,
  parseCompiledRules,
  readDeclarations,
} from "@web/test/compiled-css";

const file = fileURLToPath(new URL("./FileDiff.module.scss", import.meta.url));
const rules = parseCompiledRules(compileStylesheet(file));
const table = readDeclarations(rules, ".table");
const waiting = readDeclarations(rules, ".table[data-state=pending]");

describe("FileDiff stylesheet", () => {
  it("eases the code in over the fast time once its colours land", () => {
    expect(table.get("transition")).toBe(
      "opacity var(--motion-fast) var(--ease-out)",
    );
  });

  it("holds a waiting table dimmed", () => {
    expect(waiting.get("opacity")).toBe("0.35");
  });

  it("waits the fast time before dimming a table already on screen", () => {
    expect(waiting.get("transition-delay")).toBe("var(--motion-fast)");
    expect(waiting.has("transition")).toBe(false);
  });
});
