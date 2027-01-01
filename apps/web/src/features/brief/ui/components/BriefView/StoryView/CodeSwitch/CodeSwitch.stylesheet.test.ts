import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import { compileStylesheet, parseCompiledRules } from "@web/test/compiled-css";

const SWITCH_STYLESHEET = fileURLToPath(
  new URL("./CodeSwitch.module.scss", import.meta.url),
);
const rows = parseCompiledRules(compileStylesheet(SWITCH_STYLESHEET)).filter(
  (rule) => rule.selectors.includes(".row"),
);

describe("CodeSwitch stylesheet", () => {
  it("shows the switch on a phone and nowhere else", () => {
    const shown = rows.filter(
      (rule) => rule.declarations.get("display") === "flex",
    );
    const atRest = rows.filter((rule) => rule.media === undefined);

    expect(atRest.map((rule) => rule.declarations.get("display"))).toEqual([
      "none",
    ]);
    expect(
      shown.map((rule) => rule.media?.includes("(width <= 880px)")),
    ).toEqual([true]);
  });
});
