import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import {
  compileStylesheet,
  LINE_COMMENT_CUE_MEDIA,
  parseCompiledRules,
  readDeclarations,
} from "@web/test/compiled-css";

const SHEET = fileURLToPath(new URL("DiffRows.module.scss", import.meta.url));
const CUE_FILL = "var(--line-comment-cue)";
const HOVERING = `${LINE_COMMENT_CUE_MEDIA} and (hover: hover)`;

describe("DiffRows stylesheet", () => {
  const rules = parseCompiledRules(compileStylesheet(SHEET));

  it("paints the sign at the row hue's full strength", () => {
    const sign = readDeclarations(rules, ".sign");

    expect(sign.get("color")).toBe("var(--row-hue)");
    expect(sign.has("opacity")).toBe(false);
  });

  it("shows the comment cue on fine-pointer hover and keyboard focus only", () => {
    const cues = rules.filter(
      (rule) => rule.declarations.get("background") === CUE_FILL,
    );

    expect(cues.map((rule) => rule.media)).toEqual([
      HOVERING,
      LINE_COMMENT_CUE_MEDIA,
    ]);
    expect(cues[0]?.selectors).toContain(
      ".line[data-commentable]:hover .sign::before",
    );
    expect(cues[1]?.selectors).toEqual([
      ".line[data-commentable]:focus-visible .sign::before",
      ".line > .code[data-commentable]:focus-visible .sign::before",
    ]);
  });

  it("keeps the cue out of flow, so it moves no number, sign or code", () => {
    const cues = rules.filter(
      (rule) => rule.declarations.get("background") === CUE_FILL,
    );

    for (const cue of cues) {
      expect(cue.declarations.get("position")).toBe("absolute");
    }
  });

  it("starts the cue's pointer area where the line link's overhang ends", () => {
    const cell = readDeclarations(rules, ".line > td");
    const pressable = rules.filter(
      (rule) => rule.declarations.get("cursor") === "pointer",
    );
    const pointerAreas = pressable.filter((rule) => rule.media !== undefined);

    expect(cell.get("padding-inline")).toBe("var(--space-4-5)");
    expect(pointerAreas.map((rule) => rule.media)).toEqual([
      HOVERING,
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

  it("colours the cue from one property a line declares", () => {
    const line = readDeclarations(rules, ".line");

    expect(line.get("--line-comment-cue")).toBe("var(--color-accent)");
  });
});
