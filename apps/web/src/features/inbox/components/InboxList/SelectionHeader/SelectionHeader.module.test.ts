import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

import {
  compileStylesheet,
  parseCompiledRules,
  readDeclarations,
} from "@web/test/compiled-css";

const STYLESHEET = fileURLToPath(
  new URL("./SelectionHeader.module.scss", import.meta.url),
);

describe("SelectionHeader", () => {
  const rules = parseCompiledRules(compileStylesheet(STYLESHEET));

  it("keeps the stated total on one line", () => {
    const stated = readDeclarations(rules, ".total[data-live-read=done]");

    expect(stated.get("white-space")).toBe("nowrap");
  });

  it("lets a status that stands for the total wrap", () => {
    const anyWords = readDeclarations(rules, ".total");

    expect(anyWords.has("white-space")).toBe(false);
  });
});
