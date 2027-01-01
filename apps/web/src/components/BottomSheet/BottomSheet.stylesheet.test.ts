import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import {
  compileStylesheet,
  parseCompiledRules,
  readDeclarations,
} from "@web/test/compiled-css";

import { SHEET_DRAG_PROPERTY } from "./consts";

const SHEET = fileURLToPath(
  new URL("./BottomSheet.module.scss", import.meta.url),
);
const REDUCED_MOTION_MEDIA = "(prefers-reduced-motion: reduce)";

describe("BottomSheet stylesheet", () => {
  const rules = parseCompiledRules(compileStylesheet(SHEET));

  it("moves the sheet by the property the handle's drag writes", () => {
    const resting = rules.find(
      (rule) =>
        rule.selectors.join() === ".sheet" && rule.declarations.has("position"),
    );

    expect(resting?.declarations.get(SHEET_DRAG_PROPERTY)).toBe("0px");
    expect(resting?.declarations.get("transform")).toBe(
      `translateY(var(${SHEET_DRAG_PROPERTY}))`,
    );
  });

  it("leaves faster than it rises, and follows a drag with no transition", () => {
    const transitions = rules
      .filter((rule) => rule.selectors.join() === ".sheet")
      .map((rule) => rule.declarations.get("transition"));
    const closing = readDeclarations(rules, ".sheet[data-state=closing]");
    const dragging = readDeclarations(rules, ".sheet[data-dragging]");

    expect(transitions[0]).toContain(
      "transform var(--motion-slow) var(--ease-out)",
    );
    expect(closing.get("transition-duration")).toBe("var(--motion-fast)");
    expect(dragging.get("transition")).toBe("none");
  });

  it("changes height on the slide's own duration and curve", () => {
    const resting = rules.find(
      (rule) =>
        rule.selectors.join() === ".sheet" && rule.declarations.has("position"),
    );
    const parts =
      resting?.declarations
        .get("transition")
        ?.split(",")
        .map((part) => part.trim().split(/\s+/)) ?? [];
    const readTiming = (property: string) =>
      parts
        .find(([moving]) => moving === property)
        ?.slice(1)
        .join(" ");

    expect(readTiming("block-size")).toBeDefined();
    expect(readTiming("block-size")).toBe(readTiming("transform"));
  });

  it("leaves by its own height and the room it keeps under itself", () => {
    const resting = rules.find(
      (rule) =>
        rule.selectors.join() === ".sheet" && rule.declarations.has("position"),
    );
    const bottomInset = resting?.declarations.get("inset-block-end");
    const closing = readDeclarations(rules, ".sheet[data-state=closing]");

    expect(bottomInset).toBe("var(--bottom-sheet-offset)");
    expect(closing.get("transform")).toBe(
      `translateY(calc(100% + ${String(bottomInset)}))`,
    );
  });

  it("never stops a slide one bar short of the bottom edge", () => {
    const transforms = rules.map((rule) => rule.declarations.get("transform"));

    expect(transforms).not.toContain("translateY(100%)");
  });

  it("fades in place of the slide under reduced motion", () => {
    const closing = readDeclarations(
      rules,
      ".sheet[data-state=closing]",
      REDUCED_MOTION_MEDIA,
    );

    expect(closing.get("opacity")).toBe("0");
    expect(closing.get("transform")).toBe("none");
  });
});
