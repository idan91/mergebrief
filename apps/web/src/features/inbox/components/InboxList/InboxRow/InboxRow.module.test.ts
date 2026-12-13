import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

import { SMALL_MOBILE_BREAKPOINT_PX } from "@web/hooks/useMobileViewport";
import {
  compileStylesheet,
  parseCompiledRules,
  readDeclarations,
  type CompiledRule,
} from "@web/test/compiled-css";

const ROW_STYLESHEET = fileURLToPath(
  new URL("./InboxRow.module.scss", import.meta.url),
);
const REASON_STYLESHEET = fileURLToPath(
  new URL("./RowReason/RowReason.module.scss", import.meta.url),
);
const TOUCH_MEDIA = "(hover: none)";
const PHONE_MEDIA = `(width < ${String(SMALL_MOBILE_BREAKPOINT_PX)}px)`;

function readRules(): CompiledRule[] {
  return parseCompiledRules(compileStylesheet(ROW_STYLESHEET));
}

function readSelector(rule: CompiledRule): string {
  return rule.selectors.join(", ");
}

function hidesFromAssistiveTech(rule: CompiledRule): boolean {
  const display = rule.declarations.get("display");
  const visibility = rule.declarations.get("visibility");
  return display === "none" || visibility === "hidden";
}

describe("InboxRow lead slot", () => {
  it("swaps the mark for the checkbox at once under the keyboard cursor", () => {
    const cursor = readRules().find((rule) =>
      rule.selectors.includes(".row[data-cursor=true] .lead"),
    );

    expect(cursor?.selectors).toContain(".row[data-cursor=true] .state");
    expect(cursor?.declarations.get("transition")).toBe("none");
  });

  it("never takes the row checkbox out of the accessibility tree", () => {
    const hiding = readRules().filter(
      (rule) =>
        readSelector(rule).includes(".lead") && hidesFromAssistiveTech(rule),
    );

    expect(hiding.map(readSelector)).toEqual([]);
  });

  it("keeps the lead slot under a hovering pointer for its state callout", () => {
    const blocking = readRules().filter(
      (rule) =>
        rule.media !== TOUCH_MEDIA &&
        readSelector(rule).endsWith(".lead") &&
        rule.declarations.get("pointer-events") === "none",
    );

    expect(blocking.map(readSelector)).toEqual([]);
  });

  it("lets a tap on the hidden touch checkbox reach the row link", () => {
    const passing = readRules().filter(
      (rule) =>
        rule.media === TOUCH_MEDIA &&
        rule.declarations.get("pointer-events") === "none",
    );

    expect(passing.map(readSelector)).toEqual([".lead"]);
  });

  it("shows a tappable checkbox in every row while selecting", () => {
    const selecting = readRules().filter((rule) => {
      const selector = readSelector(rule);
      return (
        selector.includes("[data-selecting=true]") && selector.endsWith(".lead")
      );
    });
    const selector = selecting.map(readSelector).join();
    const outranksTouchLead =
      selector.startsWith(".row") && selector.endsWith(" .lead");

    expect(selecting).toHaveLength(1);
    expect(outranksTouchLead).toBe(true);
    expect(selecting[0]?.media).toBeUndefined();
    expect(selecting[0]?.declarations.get("opacity")).toBe("1");
    expect(selecting[0]?.declarations.get("pointer-events")).toBe("auto");
  });
});

describe("InboxRow on a phone", () => {
  const rules = readRules();
  const reasonRules = parseCompiledRules(compileStylesheet(REASON_STYLESHEET));

  it("lets the title take two lines and no more", () => {
    const title = readDeclarations(rules, ".title", PHONE_MEDIA);
    const titleText = readDeclarations(rules, ".titleText", PHONE_MEDIA);

    expect(title.get("block-size")).toBe("auto");
    expect(title.get("max-block-size")).toBe("2.5rem");
    expect(titleText.get("-webkit-line-clamp")).toBe("2");
    expect(titleText.get("white-space")).toBe("normal");
  });

  it("keeps the held reason visible on a line of its own", () => {
    const hiding = rules.filter(
      (rule) =>
        readSelector(rule).includes(".reason") &&
        rule.declarations.get("display") === "none",
    );
    const reason = readDeclarations(rules, ".sub > .reason", PHONE_MEDIA);
    const wrapping = readDeclarations(rules, ".sub:has(.reason)", PHONE_MEDIA);

    expect(hiding.map(readSelector)).toEqual([]);
    expect(reason.get("flex-basis")).toBe("100%");
    expect(wrapping.get("flex-wrap")).toBe("wrap");
    expect(wrapping.get("block-size")).toBe("auto");
  });

  it("holds the meta line to one line while the reason wraps", () => {
    const meta = readDeclarations(rules, ".meta", PHONE_MEDIA);

    expect(meta.get("display")).toBe("flex");
    expect(meta.get("flex")).toBe("1 1 100%");
    expect(meta.has("flex-wrap")).toBe(false);
    expect(meta.get("overflow-x")).toBe("clip");
  });

  it("caps the reason at two lines", () => {
    const text = readDeclarations(reasonRules, ".text", PHONE_MEDIA);

    expect(text.get("-webkit-line-clamp")).toBe("2");
  });

  it("moves the states and actions to their own line under the text", () => {
    const main = readDeclarations(rules, ".main", PHONE_MEDIA);
    const end = readDeclarations(rules, ".end", PHONE_MEDIA);

    expect(main.get("grid-column")).toBe("1/-1");
    expect(end.get("grid-row")).toBe("2");
    expect(end.get("grid-column")).toBe("2/-1");
  });

  it("keeps the desktop row's meta items inline beside the reason", () => {
    const meta = readDeclarations(rules, ".meta");

    expect(meta.get("display")).toBe("contents");
  });
});
