import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import {
  compileStylesheet,
  LINE_COMMENT_CUE_MEDIA,
  parseCompiledRules,
  readDeclarations,
} from "@web/test/compiled-css";

const SHEET = fileURLToPath(
  new URL("LineLinkButton.module.scss", import.meta.url),
);
const OVERHANG = "var(--diff-number-overhang)";

describe("LineLinkButton stylesheet", () => {
  const rules = parseCompiledRules(compileStylesheet(SHEET));

  it("centres the link on its digits where no comment cue shows", () => {
    const slot = readDeclarations(rules, ".slot");

    expect(slot.get("inset-inline-start")).toBe("50%");
    expect(slot.get("translate")).toBe("-50% -50%");
  });

  it("ends the link its overhang past the digits where the cue shows", () => {
    const slot = readDeclarations(rules, ".slot", LINE_COMMENT_CUE_MEDIA);

    expect(slot.get("inset-inline")).toBe(`auto calc(-1 * ${OVERHANG})`);
    expect(slot.get("translate")).toBe("0 -50%");
  });

  it("keeps the number on the digits it covers", () => {
    const number = readDeclarations(
      rules,
      ".slot > .number[data-width]",
      LINE_COMMENT_CUE_MEDIA,
    );

    expect(number.get("padding-inline-end")).toBe(OVERHANG);
    expect(number.get("border-inline-end-width")).toBe("0");
    expect(number.get("justify-items")).toBe("end");
  });
});
