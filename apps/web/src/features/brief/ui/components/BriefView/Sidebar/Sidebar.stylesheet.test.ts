import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import { compileStylesheet, parseCompiledRules } from "@web/test/compiled-css";
import { HARDWARE_KEYBOARD_ATTRIBUTE } from "@web/utils/hardware-keyboard";

const SHEET = fileURLToPath(new URL("./Sidebar.module.scss", import.meta.url));
const TOUCH_SCREEN = "(hover: none)";
const SHORTCUTS_BUTTON = ".shortcutsTrigger:is(button)";

describe("Sidebar stylesheet", () => {
  const rules = parseCompiledRules(compileStylesheet(SHEET));

  it("hides the shortcuts button on touch until a real key is pressed", () => {
    const hidden = rules.filter(
      (rule) =>
        rule.declarations.get("display") === "none" &&
        rule.selectors.some((selector) => selector.includes(SHORTCUTS_BUTTON)),
    );

    expect(hidden.map((rule) => [rule.media, rule.selectors])).toEqual([
      [
        TOUCH_SCREEN,
        [`:root:not([${HARDWARE_KEYBOARD_ATTRIBUTE}]) ${SHORTCUTS_BUTTON}`],
      ],
    ]);
  });
});
