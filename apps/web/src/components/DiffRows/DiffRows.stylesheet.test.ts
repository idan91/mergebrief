import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import {
  compileStylesheet,
  parseCompiledRules,
  readDeclarations,
} from "@web/test/compiled-css";

const SHEET = fileURLToPath(new URL("DiffRows.module.scss", import.meta.url));
const CUE_FILL = "var(--line-comment-cue)";
const WIDE_FINE_POINTER = "(width > 880px) and (pointer: fine)";
const HOVERING = `${WIDE_FINE_POINTER} and (hover: hover)`;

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
      WIDE_FINE_POINTER,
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

  it("colours the cue from one property a line declares", () => {
    const line = readDeclarations(rules, ".line");

    expect(line.get("--line-comment-cue")).toBe("var(--color-accent)");
  });
});
