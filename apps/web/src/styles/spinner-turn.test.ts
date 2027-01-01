import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import {
  compileScss,
  compileStylesheet,
  parseCompiledRules,
  readDeclarations,
} from "@web/test/compiled-css";

const REDUCED_MOTION_MEDIA = "(prefers-reduced-motion: reduce)";
const TURN = "spinner-turn var(--motion-spin) linear infinite";
const PULSE =
  "spinner-pulse var(--motion-read) var(--ease-in-out) infinite alternate";

const SPINNER_STYLESHEETS = [
  "../components/SignInPage/SignInPage.module.scss",
  "../components/MarkdownTextarea/MentionList/MentionList.module.scss",
];

describe("mixins.spinner-turn", () => {
  it("turns the ring, and pulses it in place with motion reduced", () => {
    const rules = parseCompiledRules(
      compileScss('@use "mixins"; .ring { @include mixins.spinner-turn; }'),
    );

    expect(readDeclarations(rules, ".ring").get("animation")).toBe(TURN);
    expect(
      readDeclarations(rules, ".ring", REDUCED_MOTION_MEDIA).get("animation"),
    ).toBe(PULSE);
  });

  it.each(SPINNER_STYLESHEETS)(
    "keeps %s moving with motion reduced",
    (path) => {
      const sheet = fileURLToPath(new URL(path, import.meta.url));
      const rules = parseCompiledRules(compileStylesheet(sheet));

      expect(
        readDeclarations(rules, ".spinner", REDUCED_MOTION_MEDIA).get(
          "animation",
        ),
      ).toBe(PULSE);
    },
  );
});
