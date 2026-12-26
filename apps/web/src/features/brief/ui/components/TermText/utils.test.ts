import { describe, expect, it } from "vitest";
import type { ExplanationAnswer } from "types/explanation";
import { locateTerms, splitTerms } from "./utils";

const BRIEF = { term: "brief", meaning: "What the reviewer reads." };
const SESSION = {
  term: "review session",
  meaning: "Your work on one pull request.",
};
const REVIEW = { term: "review", meaning: "One reading of a change." };
const passage: ExplanationAnswer["outcomes"][number]["first"] = {
  kind: "code",
  path: "a.ts",
  ref: "a".repeat(40),
  side: "new",
  hunk: 0,
  startId: 1,
  endId: 1,
  startLine: 1,
  endLine: 1,
  lines: ["a();"],
};

function readMarks(text: string, terms = [BRIEF, REVIEW, SESSION]) {
  const segments = splitTerms(text, terms);
  expect(segments.map((segment) => segment.text).join("")).toBe(text);
  return segments
    .filter(({ term }) => term)
    .map((segment) => [segment.offset, segment.text]);
}

describe("splitTerms", () => {
  it.each([
    ["the first use only", "A brief is a brief.", [[2, "brief"]]],
    ["any casing and a plural", "Briefs open.", [[0, "Briefs"]]],
    ["no part of a longer word", "Briefly, a debrief or brief-like.", []],
    ["nothing inside code", "Runs `brief` for a brief.", [[19, "brief"]]],
    [
      "the longer of two that overlap",
      "A review session.",
      [[2, "review session"]],
    ],
    [
      "both where they stand apart",
      "A review has a review session.",
      [
        [2, "review"],
        [15, "review session"],
      ],
    ],
    ["nothing in an empty text", "", []],
  ])("marks %s", (_case, text, expected) => {
    expect(readMarks(text)).toEqual(expected);
  });

  it("reads a term's own punctuation as text", () => {
    const term = { term: "C++ (core)", meaning: "The engine." };
    expect(readMarks("The C++ (core) runs.", [term])).toEqual([
      [4, "C++ (core)"],
    ]);
  });
});

describe("locateTerms", () => {
  it("gives each term to the first text, folded text last", () => {
    const answer: ExplanationAnswer = {
      headline: "A brief opens.",
      summary: "",
      why: "People waited.",
      check: { text: "The brief that failed." },
      terms: [BRIEF, REVIEW, SESSION],
      smaller: [{ title: "Session", text: "A review session stays.", passage }],
      outcomes: [
        {
          id: "1",
          title: "A review",
          explanation: "The brief opens.",
          how: "Each review session needs a review.",
          first: passage,
          related: [],
          gaps: [],
        },
      ],
    };
    expect([...locateTerms(answer)]).toEqual([
      ["The brief that failed.", [BRIEF]],
      ["A review session stays.", [SESSION]],
      ["Each review session needs a review.", [REVIEW]],
    ]);
  });
});
