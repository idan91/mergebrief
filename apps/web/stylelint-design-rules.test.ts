import { fileURLToPath } from "node:url";

import stylelint from "stylelint";
import { describe, expect, it } from "vitest";

const CONFIG_FILE = fileURLToPath(
  new URL("./.stylelintrc.json", import.meta.url),
);
const MODULE_FILE = "./src/probe.module.scss";
const TOKENS_FILE = "./src/styles/tokens.scss";
const VALUE_RULE = "declaration-property-value-allowed-list";
const HOLDER_RULE = "declaration-property-value-disallowed-list";
const PROPERTY_RULE = "property-disallowed-list";
const DESIGN_RULES = new Set([VALUE_RULE, HOLDER_RULE, PROPERTY_RULE]);

async function lintDesignRules(
  code: string,
  file: string = MODULE_FILE,
): Promise<string[]> {
  const { results } = await stylelint.lint({
    code,
    codeFilename: fileURLToPath(new URL(file, import.meta.url)),
    configFile: CONFIG_FILE,
  });
  const rules = results.flatMap((result) =>
    result.warnings.map((warning) => warning.rule),
  );
  return rules.filter((rule) => DESIGN_RULES.has(rule)).toSorted();
}

describe("primitive colour tokens in a module", () => {
  it("flags a grey, an accent step and a theme number read in a module", async () => {
    const code =
      ".a {\n  color: var(--gray-400);\n  background: var(--accent-400);\n\n  --hue: var( --theme-hue);\n}\n";

    expect(await lintDesignRules(code)).toEqual([
      HOLDER_RULE,
      HOLDER_RULE,
      HOLDER_RULE,
    ]);
  });

  it("flags a primitive held in a Sass variable", async () => {
    expect(await lintDesignRules("$edge: var(--vermilion-500);\n")).toEqual([
      HOLDER_RULE,
    ]);
  });

  it("passes semantic colour tokens", async () => {
    const code =
      ".a {\n  color: var(--color-text-1);\n  background: var(--color-accent);\n  border-color: var(--color-brand-strong);\n}\n";

    expect(await lintDesignRules(code)).toEqual([]);
  });

  it("passes a primitive read inside tokens.scss", async () => {
    const code = ":root {\n  --color-ground: var(--gray-950);\n}\n";

    expect(await lintDesignRules(code, TOKENS_FILE)).toEqual([]);
  });
});

describe("type and overlay bans", () => {
  it("flags a font weight outside the loaded three", async () => {
    expect(await lintDesignRules(".a {\n  font-weight: 700;\n}\n")).toEqual([
      VALUE_RULE,
    ]);
  });

  it("passes the loaded weights and inherit", async () => {
    const code =
      ".a {\n  font-weight: 400;\n}\n\n.b {\n  font-weight: 600;\n}\n\n.c {\n  font-weight: inherit;\n}\n";

    expect(await lintDesignRules(code)).toEqual([]);
  });

  it("flags text-transform and both small-caps spellings", async () => {
    const code =
      ".a {\n  font-variant: small-caps;\n  font-variant-caps: all-small-caps;\n  text-transform: uppercase;\n}\n";

    expect(await lintDesignRules(code)).toEqual([
      VALUE_RULE,
      PROPERTY_RULE,
      PROPERTY_RULE,
    ]);
  });

  it("passes tabular numerals through font-variant", async () => {
    expect(
      await lintDesignRules(".a {\n  font-variant: tabular-nums;\n}\n"),
    ).toEqual([]);
  });

  it("flags a backdrop blur, prefixed or not", async () => {
    const code =
      ".a {\n  -webkit-backdrop-filter: blur(4px);\n  backdrop-filter: blur(4px);\n}\n";

    expect(await lintDesignRules(code)).toEqual([PROPERTY_RULE, PROPERTY_RULE]);
  });
});
