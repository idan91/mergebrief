import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import { MOBILE_QUERY } from "@web/hooks/useMobileViewport";
import {
  compileStylesheet,
  LINE_COMMENT_CUE_MEDIA,
  LINE_COMMENT_HOVER_MEDIA,
  normalizeMediaQuery,
  parseCompiledRules,
  readDeclarations,
} from "@web/test/compiled-css";

const SHEET = fileURLToPath(new URL("DiffRows.module.scss", import.meta.url));
const TOKENS = fileURLToPath(
  new URL("../../styles/tokens.scss", import.meta.url),
);
const CUE_FILL = "var(--color-accent)";
const FOCUSED_CUE =
  ".line[data-commentable]:focus-visible .sign::before, .line > .code[data-commentable]:focus-visible .sign::before";
const REM_LENGTH = /^(\d*\.?\d+)rem$/;

/** A compiled length in rem: two of them compare alike at every root font size. */
function readRem(value: string | undefined): number {
  const length = REM_LENGTH.exec(value ?? "")?.[1];
  if (length === undefined) {
    throw new Error(`${String(value)} is not a rem length`);
  }
  return Number(length);
}

describe("DiffRows stylesheet", () => {
  const rules = parseCompiledRules(compileStylesheet(SHEET));

  it("paints the sign at the row hue's full strength", () => {
    const sign = readDeclarations(rules, ".sign");

    expect(sign.get("color")).toBe("var(--row-hue)");
    expect(sign.has("opacity")).toBe(false);
  });

  it("shows the comment cue on fine-pointer hover", () => {
    const [hovered] = rules.filter(
      (rule) => rule.declarations.get("background") === CUE_FILL,
    );

    expect(hovered?.media).toBe(LINE_COMMENT_HOVER_MEDIA);
    expect(hovered?.selectors).toContain(
      ".line[data-commentable]:hover .sign::before",
    );
  });

  it("shows the comment cue on keyboard focus whatever the pointer", () => {
    const cue = readDeclarations(rules, FOCUSED_CUE, LINE_COMMENT_CUE_MEDIA);

    expect(cue.get("background")).toBe(CUE_FILL);
    expect(cue.get("mask-composite")).toBe("exclude");
  });

  it("underlines a focused line's sign where the gutter has no room", () => {
    const phoneMarks = rules.filter(
      (rule) =>
        rule.selectors.join(", ") === FOCUSED_CUE &&
        rule.declarations.get("background") === CUE_FILL &&
        rule.media !== LINE_COMMENT_CUE_MEDIA,
    );
    const [mark] = phoneMarks;

    expect(phoneMarks).toHaveLength(1);
    expect(normalizeMediaQuery(mark?.media ?? "")).toEqual(
      normalizeMediaQuery(MOBILE_QUERY),
    );
    expect(mark?.declarations.get("inset-block-end")).toBe("0");
    expect(mark?.declarations.get("inset-inline")).toBe("0");
    expect(mark?.declarations.get("block-size")).toBe("2px");
    expect(mark?.declarations.has("mask")).toBe(false);
  });

  it("keeps the cue out of flow, so it moves no number, sign or code", () => {
    const cues = rules.filter(
      (rule) => rule.declarations.get("background") === CUE_FILL,
    );

    for (const cue of cues) {
      expect(cue.declarations.get("position")).toBe("absolute");
    }
  });

  it("fits the cue and its gap in the gutter at any root font size", () => {
    const tokens = readDeclarations(
      parseCompiledRules(compileStylesheet(TOKENS)),
      ":root",
    );
    const cue = readDeclarations(rules, FOCUSED_CUE, LINE_COMMENT_CUE_MEDIA);
    const gutter = 2 * readRem(tokens.get("--space-4-5"));
    const overhang = readRem(tokens.get("--space-1"));
    const cueSize = readRem(cue.get("inline-size"));
    const cueReach = cueSize + readRem(tokens.get("--space-2"));

    expect(tokens.get("--diff-number-overhang")).toBe("var(--space-1)");
    expect(cue.get("inset-inline-end")).toBe("calc(100% + var(--space-2))");
    expect(cue.get("block-size")).toBe(cue.get("inline-size"));
    expect(cueReach).toBeLessThanOrEqual(gutter - overhang);
    expect(cueSize).toBeLessThanOrEqual(readRem(tokens.get("--diff-line-box")));
  });

  it("starts the cue's pointer area where the line link's overhang ends", () => {
    const cell = readDeclarations(rules, ".line > td");
    const pressable = rules.filter(
      (rule) => rule.declarations.get("cursor") === "pointer",
    );
    const pointerAreas = pressable.filter((rule) => rule.media !== undefined);

    expect(cell.get("padding-inline")).toBe("var(--space-4-5)");
    expect(pointerAreas.map((rule) => rule.media)).toEqual([
      LINE_COMMENT_HOVER_MEDIA,
      LINE_COMMENT_CUE_MEDIA,
    ]);
    expect(pointerAreas[1]?.selectors).toEqual([
      ".line[data-commentable]:focus-visible .sign::after",
      ".line > .code[data-commentable]:focus-visible .sign::after",
    ]);
    for (const area of pointerAreas) {
      expect(area.declarations.get("inset-inline")).toBe(
        "calc(var(--diff-number-overhang) - 2 * var(--space-4-5)) 0",
      );
    }
  });
});
