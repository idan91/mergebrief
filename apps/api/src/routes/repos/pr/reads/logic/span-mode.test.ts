import { describe, expect, it } from "vitest";
import { isWholePullRequestPair } from "./span-mode";

const BASE = "b".repeat(40);
const OTHER_BASE = "e".repeat(40);
const HEAD_1 = "1".repeat(40);
const HEAD_2 = "2".repeat(40);

const BRIEF_PAIRS = [
  { base: BASE, head: HEAD_1 },
  { base: OTHER_BASE, head: HEAD_2 },
];
const CURRENT_BASE = OTHER_BASE;

describe("isWholePullRequestPair", () => {
  it("reads a Brief's own base and head as the whole PR", () => {
    const pair = { base: BASE, head: HEAD_1 };

    expect(isWholePullRequestPair(pair, BRIEF_PAIRS, CURRENT_BASE)).toBe(true);
  });

  it("reads a pair on the PR's current base as the whole PR", () => {
    const pair = { base: "f".repeat(40), head: HEAD_2 };

    expect(isWholePullRequestPair(pair, [], "f".repeat(40))).toBe(true);
  });

  it("reads a stacked base equal to a briefed head as the whole PR", () => {
    const stacked = { base: HEAD_1, head: HEAD_2 };

    expect(isWholePullRequestPair(stacked, BRIEF_PAIRS, HEAD_1)).toBe(true);
  });

  it("leaves a pair of two briefed heads to the marks row", () => {
    const pair = { base: HEAD_1, head: HEAD_2 };

    expect(isWholePullRequestPair(pair, BRIEF_PAIRS, CURRENT_BASE)).toBe(false);
  });
});
