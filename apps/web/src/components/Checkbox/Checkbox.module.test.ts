import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

import {
  compileStylesheet,
  parseCompiledRules,
  type CompiledRule,
} from "@web/test/compiled-css";

const CHECKBOX_STYLESHEET = fileURLToPath(
  new URL("./Checkbox.module.scss", import.meta.url),
);
const HOUSE_CURVE = "var(--ease-out)";
const TOUCH_MEDIA = "(pointer: coarse)";
const BOX_SIZE = "18px";
/** 44px. */
const TOUCH_AREA = "2.75rem";
const WHERE_OPEN = ":where(";
/** A selector that ends on a descendant's class styles that descendant, not the root. */
const ENDS_ON_DESCENDANT = /\s\.[\w-]+$/;
/** Nothing, or one pseudo-element: all a root selector may hold outside `:where()`. */
const NO_CLASS_WEIGHT = /^(::[\w-]+)?$/;

function readRules(): CompiledRule[] {
  return parseCompiledRules(compileStylesheet(CHECKBOX_STYLESHEET));
}

/** The index after the parenthesis that closes a group opened before `start`. */
function findGroupEnd(selector: string, start: number): number {
  let depth = 1;
  let index = start;

  while (index < selector.length && depth > 0) {
    if (selector[index] === "(") {
      depth += 1;
    }
    if (selector[index] === ")") {
      depth -= 1;
    }
    index += 1;
  }
  return index;
}

/** The selector with each `:where()` group cut out: what is left carries its weight. */
function dropWhereGroups(selector: string): string {
  let weighted = "";
  let index = 0;

  while (index < selector.length) {
    if (selector.startsWith(WHERE_OPEN, index)) {
      index = findGroupEnd(selector, index + WHERE_OPEN.length);
    } else {
      weighted += selector[index];
      index += 1;
    }
  }
  return weighted;
}

/** Every selector that styles the root label itself or its pseudo-element. */
function listRootSelectors(rules: readonly CompiledRule[]): string[] {
  return rules
    .flatMap((rule) => rule.selectors)
    .filter((selector) => selector.includes(".root"))
    .filter((selector) => !ENDS_ON_DESCENDANT.test(selector));
}

describe("Checkbox styles", () => {
  it("draws an 18px box", () => {
    const box = readRules().find((rule) => rule.selectors.includes(".box"));

    expect(box?.declarations.get("width")).toBe(BOX_SIZE);
    expect(box?.declarations.get("height")).toBe(BOX_SIZE);
  });

  it("draws the tick in on the house curve", () => {
    const tick = readRules().find((rule) =>
      rule.selectors.includes(".box::after"),
    );
    const parts = tick?.declarations.get("transition")?.split(",") ?? [];

    expect(parts).toHaveLength(2);
    for (const part of parts) {
      expect(part).toContain(HOUSE_CURVE);
    }
  });

  it("gives the label a 44px area on a coarse pointer and on no other", () => {
    const areas = readRules().filter((rule) =>
      rule.selectors.includes(":where(.root)::after"),
    );
    const [area] = areas;

    expect(areas.map((rule) => rule.media)).toEqual([TOUCH_MEDIA]);
    expect(area?.declarations.get("min-inline-size")).toBe(TOUCH_AREA);
    expect(area?.declarations.get("min-block-size")).toBe(TOUCH_AREA);
  });

  it("gives no rule on the label class weight, so a caller's class wins", () => {
    const rootSelectors = listRootSelectors(readRules());
    const weighted = rootSelectors.filter(
      (selector) => !NO_CLASS_WEIGHT.test(dropWhereGroups(selector)),
    );

    expect(rootSelectors).toContain(":where(.root)");
    expect(weighted).toEqual([]);
  });
});
