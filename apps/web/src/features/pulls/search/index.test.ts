import { describe, expect, it } from "vitest";

import { buildPrSearch, parsePrSearch } from ".";
import type { PrBriefSearch, PrSearchChange } from "./types";

const EVERY_PARAM: PrBriefSearch = {
  rev: 3,
  view: "changes",
  compare: "previous-brief",
  diff: "split",
  focus: true,
  l: "chunk-a.R10-R12",
  thread: 9001,
  verdicts: "approved,commented",
  reviewers: "alice,bob",
  reviews: "all",
};

describe("parsePrSearch", () => {
  it("reads every param the PR page knows", () => {
    expect(
      parsePrSearch({
        rev: 3,
        view: "changes",
        compare: "previous-brief",
        diff: "split",
        focus: true,
        l: "chunk-a.R10-R12",
        thread: 9001,
        verdicts: "approved,commented",
        reviewers: "alice,bob",
        reviews: "all",
      }),
    ).toEqual(EVERY_PARAM);
  });

  it("reads rev and thread spelled as digit strings", () => {
    expect(parsePrSearch({ rev: "2", thread: "7", focus: "true" })).toEqual({
      rev: 2,
      thread: 7,
      focus: true,
    });
  });

  it("drops a rev or thread that is not a positive integer", () => {
    for (const bad of [0, -1, 1.5, "x", "", null, true]) {
      expect(parsePrSearch({ rev: bad, thread: bad })).toEqual({});
    }
  });

  it("omits invalid View, Compare, diff, focus and link values", () => {
    expect(
      parsePrSearch({
        view: "all",
        compare: "never",
        diff: "wide",
        focus: "yes",
        l: "",
      }),
    ).toEqual({});
  });

  it("canonicalizes the filter params and drops unknown tokens", () => {
    expect(
      parsePrSearch({
        verdicts: "nonsense,commented,dismissed,approved",
        reviewers: " alice ,,bob",
        reviews: "latest",
      }),
    ).toEqual({ verdicts: "approved,commented", reviewers: "alice,bob" });
  });

  it("drops params outside the vocabulary", () => {
    expect(
      parsePrSearch({ utm_source: "mail", base: "b", head: "h", rev: 1 }),
    ).toEqual({ rev: 1 });
  });
});

describe("buildPrSearch", () => {
  it("writes each param so parse reads it back", () => {
    const writes: PrSearchChange[] = [
      { rev: 3 },
      { view: "full" },
      { compare: "off" },
      { diff: "unified" },
      { focus: true },
      { l: "chunk-b" },
      { thread: 12 },
      { verdicts: "changes-requested" },
      { reviewers: "carol" },
      { reviews: "all" },
    ];

    for (const change of writes) {
      const written = buildPrSearch({ rev: 1 }, change);

      expect(written).toMatchObject(change);
      expect(parsePrSearch({ ...written })).toEqual(written);
    }
  });

  it("drops a key the change sets to undefined", () => {
    expect(
      buildPrSearch(EVERY_PARAM, {
        rev: undefined,
        thread: undefined,
        l: undefined,
      }),
    ).toEqual({
      view: "changes",
      compare: "previous-brief",
      diff: "split",
      focus: true,
      verdicts: "approved,commented",
      reviewers: "alice,bob",
      reviews: "all",
    });
  });

  it("writes rev ahead of thread", () => {
    const written = buildPrSearch({ thread: 4, l: "c1" }, { rev: 2 });

    expect(Object.keys(written)).toEqual(["rev", "l", "thread"]);
  });
});
