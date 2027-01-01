import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import {
  compileStylesheet,
  parseCompiledRules,
  readDeclarations,
  type CompiledRule,
} from "@web/test/compiled-css";

const SHEET = fileURLToPath(
  new URL("./FocusPanel.module.scss", import.meta.url),
);
const CLOSED_PANEL = ".panel[data-state=closed]";
const HOUSE_CURVE = "var(--ease-out)";
const MOVING_PROPERTIES = ["opacity", "transform"];

describe("FocusPanel stylesheet", () => {
  const rules = parseCompiledRules(compileStylesheet(SHEET));

  it("takes the panel out on the house curve", () => {
    const parts =
      readDeclarations(rules, CLOSED_PANEL)
        .get("transition")
        ?.split(",")
        .map((part) => part.trim()) ?? [];
    const moving = parts.filter((part) =>
      MOVING_PROPERTIES.some((property) => part.startsWith(property)),
    );

    expect(moving).toHaveLength(MOVING_PROPERTIES.length);
    for (const part of moving) {
      expect(part).toContain(HOUSE_CURVE);
    }
  });
});

const BRIEF_VIEW = fileURLToPath(new URL("../", import.meta.url));
const INSTANT_MAIN = ':global(.main[data-focus-panel-motion="instant"])';
const INSTANT_PANEL = ".panel[data-motion=instant]";

function readRules(path: string): CompiledRule[] {
  return parseCompiledRules(compileStylesheet(`${BRIEF_VIEW}${path}`));
}

/** The transition each rule naming `selector` sets, in source order. */
function listTransitions(rules: CompiledRule[], selector: string): string[] {
  return rules
    .filter((rule) => rule.selectors.includes(selector))
    .map((rule) => rule.declarations.get("transition"))
    .filter((transition) => transition !== undefined);
}

describe("focus panel S key motion", () => {
  it("drops the panel's slide after the closed state sets its exit", () => {
    const rules = readRules("FocusPanel/FocusPanel.module.scss");
    const order = rules
      .filter((rule) => rule.declarations.has("transition"))
      .map((rule) => rule.selectors.join(", "));

    expect(listTransitions(rules, INSTANT_PANEL)).toEqual(["none"]);
    expect(order.indexOf(INSTANT_PANEL)).toBeGreaterThan(
      order.indexOf(".panel[data-state=closed]"),
    );
  });

  it("moves the focused card and its footer at once with the panel", () => {
    const story = readRules("StoryView/StoryView.module.scss");
    const footer = readRules("StoryView/ChunkFooter/ChunkFooter.module.scss");

    expect(listTransitions(story, `${INSTANT_MAIN} .group`)).toEqual(["none"]);
    expect(listTransitions(footer, `${INSTANT_MAIN} .footer`)).toEqual([
      "none",
    ]);
  });
});
