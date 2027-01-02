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
const FOCUSED_PLUS = FOCUSED_CUE.replaceAll("::before", "::after");
const LINE_BOX = "var(--diff-line-box)";
const RING_WIDTH_REM = 2 / 16;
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
  });

  it("underlines a focused line's sign clear of the ring on a phone", () => {
    const phoneMarks = rules.filter(
      (rule) =>
        rule.selectors.join(", ") === FOCUSED_CUE &&
        rule.declarations.get("background") === CUE_FILL &&
        rule.media !== LINE_COMMENT_CUE_MEDIA,
    );
    const [mark] = phoneMarks;
    const ring = readDeclarations(rules, ".line:focus-visible");
    const ringDepth = -Number.parseInt(ring.get("outline-offset") ?? "", 10);

    expect(phoneMarks).toHaveLength(1);
    expect(normalizeMediaQuery(mark?.media ?? "")).toEqual(
      normalizeMediaQuery(MOBILE_QUERY),
    );
    expect(
      Number.parseInt(mark?.declarations.get("inset-block-end") ?? "", 10),
    ).toBeGreaterThan(ringDepth);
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

  it("draws the cue solid, so nothing shows through its plus", () => {
    const face = readDeclarations(rules, FOCUSED_CUE, LINE_COMMENT_CUE_MEDIA);
    const plus = readDeclarations(rules, FOCUSED_PLUS, LINE_COMMENT_CUE_MEDIA);

    expect(face.has("mask")).toBe(false);
    expect(plus.get("mask")).toContain("plus.svg");
    expect(plus.get("background")).toBe("var(--color-ground)");
  });

  it("centres the cue and its pointer area on the sign", () => {
    const face = readDeclarations(rules, FOCUSED_CUE, LINE_COMMENT_CUE_MEDIA);
    const plus = readDeclarations(rules, FOCUSED_PLUS, LINE_COMMENT_CUE_MEDIA);
    const size = face.get("inline-size");

    expect(face.get("block-size")).toBe(size);
    expect(face.get("inset-inline-start")).toBe(
      `calc((1ch - ${String(size)}) / 2)`,
    );
    expect(plus.get("inline-size")).toBe(LINE_BOX);
    expect(plus.get("inset-inline-start")).toBe(
      `calc((1ch - ${LINE_BOX}) / 2)`,
    );
    expect(plus.get("cursor")).toBe("pointer");
  });

  it("leaves room for the focus ring above and below the cue", () => {
    const tokens = readDeclarations(
      parseCompiledRules(compileStylesheet(TOKENS)),
      ":root",
    );
    const face = readDeclarations(rules, FOCUSED_CUE, LINE_COMMENT_CUE_MEDIA);
    const spare =
      readRem(tokens.get("--diff-line-box")) - readRem(face.get("block-size"));

    expect(spare).toBeGreaterThan(2 * RING_WIDTH_REM);
  });

  it("draws a focused line's ring inside the row and over its number cells", () => {
    const row = readDeclarations(rules, ".line:focus-visible");
    const cells = readDeclarations(
      rules,
      ".line:focus-visible > td:not(.code, .oldNumber)",
    );
    const oldNumber = readDeclarations(
      rules,
      ".line:focus-visible > .oldNumber",
      LINE_COMMENT_CUE_MEDIA,
    );

    expect(row.get("outline-offset")).toBe("-2px");
    expect(row.get("z-index")).toBe("0");
    expect(cells.get("z-index")).toBe("-1");
    expect(oldNumber.get("z-index")).toBe("-1");
  });
});
