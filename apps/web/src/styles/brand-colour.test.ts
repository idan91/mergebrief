import { describe, expect, it } from "vitest";

import { readSourceFiles } from "./test-utils";

const BRAND_READ = /var\(\s*--(?:color-brand\b|vermilion-\d)/;

/** DESIGN.md's Brand Colour Rule: the mark, the one primary action's fill, the review progress bar. */
const BRAND_READERS: Readonly<Record<string, string>> = {
  "styles/tokens.scss": "declares the brand",
  "components/Button/Button.module.scss": "the primary action's fill",
  "components/Header/Header.module.scss": "the mark",
  "components/MarkLoader/MarkLoader.module.scss": "the mark",
  "components/SignInPage/SignInPage.module.scss": "the mark",
  "features/brief/ui/components/BriefView/Header/Header.module.scss":
    "the mark and the review progress bar",
  "features/pulls/components/PrBrief/TriggerAction/MoreRuns/MoreRuns.module.scss":
    "the seam on the primary run button's caret",
};

describe("brand colour", () => {
  it("is read only where the Brand Colour Rule places it", async () => {
    const files = await readSourceFiles();
    const readers = files
      .filter(({ source }) => BRAND_READ.test(source))
      .map(({ path }) => path);

    expect(readers.toSorted()).toEqual(Object.keys(BRAND_READERS).toSorted());
  });
});
