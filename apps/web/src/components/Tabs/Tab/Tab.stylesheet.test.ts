import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import {
  compileStylesheet,
  parseCompiledRules,
  readDeclarations,
} from "@web/test/compiled-css";

const SHEET = fileURLToPath(new URL("./Tab.module.scss", import.meta.url));
const KEYBOARD_ROW_TAB = "[role=tablist]:has(:focus-visible) .tab";
const VARIANT_TAB = /^\.tab\[data-variant=\w+\]$/;

describe("Tab stylesheet", () => {
  const rules = parseCompiledRules(compileStylesheet(SHEET));

  it("switches every tab of a row the keyboard is in with no transition", () => {
    const keyboardRow = readDeclarations(rules, KEYBOARD_ROW_TAB);

    expect(keyboardRow.get("transition")).toBe("none");
  });

  it("keeps every pointer transition below the keyboard row's rule", () => {
    const pointerTransitions = rules
      .filter((rule) => rule.declarations.has("transition"))
      .filter((rule) => rule.declarations.get("transition") !== "none")
      .flatMap((rule) => rule.selectors);

    expect(pointerTransitions.length).toBeGreaterThan(0);
    for (const selector of pointerTransitions) {
      expect(selector === ".tab" || VARIANT_TAB.test(selector)).toBe(true);
    }
  });
});
