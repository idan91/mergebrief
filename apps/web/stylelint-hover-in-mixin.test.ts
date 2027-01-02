import { describe, expect, it } from "vitest";

import { lintScssProbe } from "@web/test/stylelint";

const RULE = "house/hover-in-mixin";

function lintHoverRule(code: string): Promise<string[]> {
  return lintScssProbe(code, [RULE]);
}

describe("house/hover-in-mixin", () => {
  it("flags a :hover outside the hover mixin", async () => {
    expect(
      await lintHoverRule(".row {\n  &:hover {\n    opacity: 1;\n  }\n}\n"),
    ).toEqual([RULE]);
  });

  it("passes a :hover inside the hover mixin", async () => {
    const code =
      '@use "mixins";\n\n.row {\n  @include mixins.hover {\n    &:hover {\n      opacity: 1;\n    }\n  }\n}\n';

    expect(await lintHoverRule(code)).toEqual([]);
  });

  it("passes a :hover inside a hover-capable media query", async () => {
    const code =
      "@media (hover: hover) {\n  .row:hover {\n    opacity: 1;\n  }\n}\n";

    expect(await lintHoverRule(code)).toEqual([]);
  });

  it("flags a :hover inside a media query that is not about hover", async () => {
    const code =
      "@media (width >= 40rem) {\n  .row:hover {\n    opacity: 1;\n  }\n}\n";

    expect(await lintHoverRule(code)).toEqual([RULE]);
  });
});
