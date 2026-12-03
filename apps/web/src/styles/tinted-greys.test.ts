import { describe, expect, it } from "vitest";

import { readSourceFiles, readTokenDeclarations } from "./test-utils";

const TOKENS_FILE = "styles/tokens.scss";
const GREY_STEP = /^--gray-\d+$/;
const GREY_CHROMA = String.raw`(?:var\(--gray-c\)|calc\(var\(--gray-c\) [*/] [\d.]+\))`;
const TINTED_GREY = new RegExp(
  String.raw`^oklch\([\d.]+% ${GREY_CHROMA} var\(--theme-hue\)\)$`,
);
const THEME_NUMBER = /var\(\s*--(?:theme-hue|gray-c)\b/;

describe("tinted greys", () => {
  it("builds every grey step from --gray-c and --theme-hue", async () => {
    const tokens = await readTokenDeclarations();
    const steps = [...tokens].filter(([name]) => GREY_STEP.test(name));
    const untinted = steps
      .filter(([, value]) => !TINTED_GREY.test(value))
      .map(([name, value]) => `${name}: ${value}`);

    expect(steps.length).toBeGreaterThan(0);
    expect(untinted).toEqual([]);
  });

  it("reads the hue and the grey chroma only in the tokens", async () => {
    const files = await readSourceFiles();
    const readers = files
      .filter(({ source }) => THEME_NUMBER.test(source))
      .map(({ path }) => path);

    expect(readers).toEqual([TOKENS_FILE]);
  });
});
