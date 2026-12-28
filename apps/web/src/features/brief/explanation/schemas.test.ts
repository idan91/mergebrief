import type {
  ExplanationEstimateResponse,
  ExplanationResult,
  ExplanationHistoryResponse,
} from "contract";
import type { Equals } from "types/utils";
import type { z } from "zod/v4";
import { describe, expect, it } from "vitest";
import type { ExplanationView, ExplanationAttempt } from "./types";
import { makeExplanationResult } from "../test-utils/fixtures";
import {
  buildExplanationSchema,
  type attemptSchema,
  type estimateSchema,
  type buildHistorySchema,
  type buildEvidenceSchema,
} from "./schemas";

const schemas = {
  view: true satisfies Equals<
    z.output<ReturnType<typeof buildExplanationSchema>>,
    ExplanationView
  >,
  attempt: true satisfies Equals<
    z.output<typeof attemptSchema>,
    ExplanationAttempt
  >,
  estimate: true satisfies Equals<
    z.output<typeof estimateSchema>,
    ExplanationEstimateResponse
  >,
  history: true satisfies Equals<
    z.output<ReturnType<typeof buildHistorySchema>>,
    ExplanationHistoryResponse
  >,
  evidence: true satisfies Equals<
    z.output<ReturnType<typeof buildEvidenceSchema>>,
    ExplanationResult
  >,
};

it("keeps the web reader aligned with the shared wire contract", () => {
  expect(Object.values(schemas)).not.toContain(false);
});

const SCOPE = { base: "a".repeat(40), head: "b".repeat(40) };

const RESULT = makeExplanationResult(SCOPE, "2026-12-20T12:00:00.000Z");

function readAnswer(change: object) {
  const view = buildExplanationSchema({
    ...SCOPE,
    repoId: "7",
    prNumber: 23,
    viewerId: "8",
  }).parse({
    state: "current",
    enabled: true,
    canRequest: false,
    result: { ...RESULT, answer: { ...RESULT.answer, ...change } },
  });
  return view.result?.answer;
}

it.each([
  ["reads the newest saved result", {}, true],
  ["drops one from another revision", { baseSha: "c".repeat(40) }, false],
  ["drops one it cannot read", { answer: {} }, false],
])("%s and keeps an outdated view", (_case, change, kept) => {
  const outdated = { state: "historical", enabled: true, canRequest: true };
  const saved = { ...RESULT, current: false };
  const view = buildExplanationSchema({
    ...SCOPE,
    repoId: "7",
    prNumber: 23,
    viewerId: "8",
  }).parse({ ...outdated, outdatedResult: { ...saved, ...change } });
  expect(view).toEqual(
    kept ? { ...outdated, outdatedResult: saved } : outdated,
  );
});

function readOutcome(change: object) {
  const [outcome] = RESULT.answer.outcomes;
  const answer = readAnswer({ outcomes: [{ ...outcome, ...change }] });
  return answer?.outcomes[0];
}

it("reads the area, reason and how, and drops one it cannot read", () => {
  const how = "A timer asks again.";
  expect(readAnswer({ area: "Lists", why: "" })).toEqual({
    ...RESULT.answer,
    area: "Lists",
  });
  expect(readOutcome({ how })?.how).toBe(how);
  expect(readOutcome({ how: 5 })).toEqual(RESULT.answer.outcomes[0]);
});

describe("the parts beside the outcomes", () => {
  const passage = RESULT.answer.outcomes[0]?.first;
  const step = { label: "Ask again", change: "added" };
  const parts = {
    type: "bug-fix",
    check: { text: "The first poll.", outcomeId: "1" },
    terms: [{ term: "Poll", meaning: "Asking the server again." }],
    flow: {
      caption: "One poll",
      paths: [
        {
          name: "In this PR",
          steps: [{ ...step, branch: { when: "Offline", steps: [step] } }],
        },
      ],
    },
    smaller: [{ title: "Shorter wait", text: "Two seconds.", passage }],
  };

  it("reads each of them", () => {
    expect(readAnswer(parts)).toEqual({ ...RESULT.answer, ...parts });
  });

  it.each([
    ["type", "hotfix"],
    ["check", { outcomeId: "1" }],
    ["terms", [{ term: "Poll" }]],
    ["flow", { caption: "One poll", paths: [] }],
    ["smaller", [{ title: "Shorter wait", text: "Two seconds." }]],
  ])("drops a %s it cannot read and keeps the rest", (key, value) => {
    const rest = Object.entries(parts).filter(([name]) => name !== key);
    expect(readAnswer({ ...parts, [key]: value })).toEqual({
      ...RESULT.answer,
      ...Object.fromEntries(rest),
    });
  });

  it("keeps the list of unread files when one is named with a space", () => {
    const shortened = ["meta/snapshot.json", " "];
    expect(readAnswer({ shortened })?.shortened).toEqual(shortened);
  });

  it("refuses a smaller change from another revision", () => {
    const stray = { ...passage, ref: "c".repeat(40) };
    const smaller = [{ ...parts.smaller[0], passage: stray }];
    expect(() => readAnswer({ smaller })).toThrow("Invalid input");
  });
});

it("reads sections and the groups left unexplained", () => {
  const sections = [{ title: "Lists", text: "Pages load sooner." }];
  const [outcome] = RESULT.answer.outcomes;
  const outcomes = [{ ...outcome, section: 1 }];
  const parts = { sections, outcomes, unexplained: ["Move the queue"] };
  expect(readAnswer(parts)).toEqual({ ...RESULT.answer, ...parts });
  expect(readAnswer({ sections: [{ title: "Lists" }] })).toEqual(RESULT.answer);
});

it("keeps the words of an outcome whose visual it cannot draw", () => {
  const visual = { kind: "map", caption: "Where requests go" };
  const outcome = readOutcome({ visual });
  expect(outcome?.title).toBe("Refresh");
  expect(outcome).not.toHaveProperty("visual");
});

it("reads what each case did before and does now", () => {
  const rows = [{ label: "Poll", before: "Every 5 s", after: "Every 2 s" }];
  const visual = { kind: "cases", caption: "Every poll", rows };
  expect(readOutcome({ visual })?.visual).toEqual(visual);
});

it("reads the author's pictures with or without an earlier one", () => {
  const visual = { kind: "pictures", caption: "The header", after: "asset:b" };
  expect(readOutcome({ visual })?.visual).toEqual(visual);
  const pair = { ...visual, before: "asset:a" };
  expect(readOutcome({ visual: pair })?.visual).toEqual(pair);
});

it("reads an unknown change as none", () => {
  const entry = { text: "Poll", change: "moved" };
  const sides = { before: [entry], after: [entry] };
  const comparison = { kind: "comparison", caption: "Every poll", ...sides };
  expect(readOutcome({ visual: comparison })?.visual).toMatchObject({
    before: [{ text: "Poll" }],
  });
});
