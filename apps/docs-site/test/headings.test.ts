import { describe, expect, it } from "vitest";

import { readHeadings } from "../src/headings";

describe("readHeadings", () => {
  it("reads ATX headings as plain text with their depth", () => {
    const markdown =
      "# Self-host: the `mergebrief` CLI\n\ntext\n\n## See [compose](./compose.md) ##\n";

    expect(readHeadings(markdown)).toEqual([
      { depth: 1, text: "Self-host: the mergebrief CLI" },
      { depth: 2, text: "See compose" },
    ]);
  });

  it("skips lines inside backtick and tilde fences", () => {
    const markdown = [
      "```nginx",
      "# in the http {} block",
      "```",
      "~~~~",
      "# also code",
      "```",
      "# still code",
      "~~~~",
      "## Real",
    ].join("\n");

    expect(readHeadings(markdown)).toEqual([{ depth: 2, text: "Real" }]);
  });

  it("skips a leading frontmatter block", () => {
    const markdown =
      "---\ndate: 2026-10-31\n# yaml comment\n---\n\n## Highlights\n";

    expect(readHeadings(markdown)).toEqual([{ depth: 2, text: "Highlights" }]);
  });

  it("ignores a hash with no space and an indented code line", () => {
    expect(readHeadings("#hashtag\n    # indented code\n")).toEqual([]);
  });

  it("reads a file with Windows line endings", () => {
    const markdown =
      "---\r\ndate: 2026-10-31\r\n---\r\n# Title\r\n```\r\n# code\r\n```\r\n## Setup ##\r\n";

    expect(readHeadings(markdown)).toEqual([
      { depth: 1, text: "Title" },
      { depth: 2, text: "Setup" },
    ]);
  });

  it("reads on after a line that opens with inline code in three ticks", () => {
    expect(readHeadings("```x``` inline\n\n## Setup\n")).toEqual([
      { depth: 2, text: "Setup" },
    ]);
  });

  it.each([
    ["_Note_", "Note"],
    ["A __bold__ and _plain_ word", "A bold and plain word"],
    ["_See `_private_` first_", "See _private_ first"],
    ["The `__Host-` and `_id_` names", "The __Host- and _id_ names"],
    ["snake_case_name and _open", "snake_case_name and _open"],
  ])("reads the underscores of %s as GitHub does", (heading, text) => {
    expect(readHeadings(`## ${heading}\n`)).toEqual([{ depth: 2, text }]);
  });
});
