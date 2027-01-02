import { describe, expect, it } from "vitest";

import {
  buildSuggestionAdditionRows,
  parseSuggestionBlocks,
  stripSuggestionBlocks,
} from "./utils";

describe("parseSuggestionBlocks", () => {
  it("extracts every suggestion fence from comment markdown", () => {
    expect(
      parseSuggestionBlocks(
        "Looks good\n```suggestion\nreturn next;\n```\nAnd\n```suggestion\nreturn fallback;\n```",
      ),
    ).toEqual([
      { body: "return next;", index: 0 },
      { body: "return fallback;", index: 1 },
    ]);
  });

  it("reads a suggestion whose lines end in CRLF, as GitHub's form sends", () => {
    const body =
      "Try this:\r\n```suggestion\r\nconst a = 1;\r\nreturn a;\r\n```\r\nThanks";

    expect(parseSuggestionBlocks(body)).toEqual([
      { body: "const a = 1;\nreturn a;", index: 0 },
    ]);
    expect(stripSuggestionBlocks(body)).toBe("Try this:\nThanks");
  });

  it("removes suggestion fences from the surrounding markdown", () => {
    expect(
      stripSuggestionBlocks("Before\n```suggestion\nreturn next;\n```\nAfter"),
    ).toBe("Before\nAfter");
  });
});

describe("buildSuggestionAdditionRows", () => {
  it("turns the fence body into addition rows without line numbers", () => {
    expect(buildSuggestionAdditionRows("const a = 1;\nreturn a;")).toEqual([
      { kind: "add", content: "const a = 1;" },
      { kind: "add", content: "return a;" },
    ]);
  });

  it("renders an empty fence, a deletion suggestion, as one empty row", () => {
    expect(buildSuggestionAdditionRows("")).toEqual([
      { kind: "add", content: "" },
    ]);
  });
});
