import { describe, expect, it } from "vitest";

import { readHeadingSlugs } from "../../src/anchors/slug";

describe("readHeadingSlugs", () => {
  it("numbers a repeated heading the way GitHub does", () => {
    const markdown = "# Setup\n\n## Usage\n\n## Usage\n\n### `Usage`\n";

    expect([...readHeadingSlugs(markdown)]).toEqual([
      "setup",
      "usage",
      "usage-1",
      "usage-2",
    ]);
  });
});
