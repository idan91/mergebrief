import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import { compileStylesheet, parseCompiledRules } from "@web/test/compiled-css";
import { KEY_SCROLL_EASING } from "./engine/consts";

const TOKENS = fileURLToPath(
  new URL("../../../../../../styles/tokens.scss", import.meta.url),
);

describe("timed scroll easing", () => {
  it("copies the entrance curve the stylesheets use", () => {
    const rules = parseCompiledRules(compileStylesheet(TOKENS));
    const curves = rules
      .map((rule) => rule.declarations.get("--ease-out"))
      .filter((curve) => curve !== undefined);

    expect(curves).toEqual([`cubic-bezier(${KEY_SCROLL_EASING.join(", ")})`]);
  });
});
