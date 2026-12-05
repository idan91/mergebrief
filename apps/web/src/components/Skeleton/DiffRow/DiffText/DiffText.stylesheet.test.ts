import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import { compileStylesheet, parseCompiledRules } from "@web/test/compiled-css";
import { readBarSelectors, readForcedInk } from "../../test-utils";

const SHEET = fileURLToPath(new URL("./DiffText.module.scss", import.meta.url));
const rules = parseCompiledRules(compileStylesheet(SHEET));

describe("DiffText stylesheet", () => {
  it("draws every code bar in the system's grey under forced colours", () => {
    const bars = readBarSelectors(rules);
    const inks = bars.map((bar) => readForcedInk(rules, bar));

    expect(bars).toHaveLength(4);
    expect(inks).toEqual(["GrayText", "GrayText", "GrayText", "GrayText"]);
  });
});
