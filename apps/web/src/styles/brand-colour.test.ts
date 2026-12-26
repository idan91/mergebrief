import { describe, expect, it } from "vitest";

import { parseDeclarations, readSourceFiles } from "./test-utils";

const TOKENS_FILE = "styles/tokens.scss";
const BRAND_READ = /var\(\s*--(?:color-brand\b|vermilion-\d)/;

/** DESIGN.md's Brand Colour Rule: the mark, the one primary action's fill, the review progress bar. */
const BRAND_READERS: Readonly<Record<string, string>> = {
  [TOKENS_FILE]: "declares the brand tokens, and nothing else there reads them",
  "components/Button/Button.module.scss": "the primary action's fill",
  "components/Header/Header.module.scss": "the mark",
  "components/MarkLoader/MarkLoader.module.scss": "the mark",
  "components/SignInPage/SignInPage.module.scss": "the mark",
  "features/brief/combined/CombinedPanel/CombinedReader/CombinedReader.module.scss":
    "the static MergeBrief mark during explanation recovery",
  "features/brief/ui/components/BriefView/Header/Header.module.scss":
    "the mark and the review progress bar",
  "features/pulls/components/PrBrief/TriggerAction/MoreRuns/MoreRuns.module.scss":
    "the seam on the primary run button's caret",
};

/** The only tokens.scss declarations whose value reads the brand primitives or another brand token. */
const BRAND_TOKENS: Readonly<Record<string, string>> = {
  "--color-brand": "the brand itself",
  "--color-brand-strong": "the primary action's hover fill",
};

/** The custom property a line declares, else the line itself. */
function readDeclaredName(line: string): string {
  const [name] = parseDeclarations(line).keys();
  return name ?? line.trim();
}

describe("brand colour", () => {
  it("is read only where the Brand Colour Rule places it", async () => {
    const files = await readSourceFiles();
    const readers = files
      .filter(({ source }) => BRAND_READ.test(source))
      .map(({ path }) => path);

    expect(readers.toSorted()).toEqual(Object.keys(BRAND_READERS).toSorted());
  });

  it("reads the brand in tokens.scss only to declare the brand tokens", async () => {
    const files = await readSourceFiles();
    const tokens = files.find(({ path }) => path === TOKENS_FILE);
    const lines = tokens?.source.split("\n") ?? [];
    const aliases = lines
      .filter((line) => BRAND_READ.test(line))
      .map(readDeclaredName);

    expect(aliases.toSorted()).toEqual(Object.keys(BRAND_TOKENS).toSorted());
  });
});
