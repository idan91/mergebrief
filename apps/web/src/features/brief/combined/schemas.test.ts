import type {
  CombinedEstimateResponse,
  CombinedResult,
  CombinedHistoryResponse,
} from "contract";
import type { Equals } from "types/utils";
import type { z } from "zod/v4";
import { expect, it } from "vitest";
import type { CombinedView, CombinedAttempt } from "./types";
import { makeCombinedResult } from "../test-utils/fixtures";
import {
  buildCombinedSchema,
  type attemptSchema,
  type estimateSchema,
  type buildHistorySchema,
  type buildEvidenceSchema,
} from "./schemas";

const schemas = {
  view: true satisfies Equals<
    z.output<ReturnType<typeof buildCombinedSchema>>,
    CombinedView
  >,
  attempt: true satisfies Equals<
    z.output<typeof attemptSchema>,
    CombinedAttempt
  >,
  estimate: true satisfies Equals<
    z.output<typeof estimateSchema>,
    CombinedEstimateResponse
  >,
  history: true satisfies Equals<
    z.output<ReturnType<typeof buildHistorySchema>>,
    CombinedHistoryResponse
  >,
  evidence: true satisfies Equals<
    z.output<ReturnType<typeof buildEvidenceSchema>>,
    CombinedResult
  >,
};

it("keeps the web reader aligned with the shared wire contract", () => {
  expect(Object.values(schemas)).not.toContain(false);
});

const SCOPE = { base: "a".repeat(40), head: "b".repeat(40) };

const RESULT = makeCombinedResult(SCOPE, "2026-12-20T12:00:00.000Z");

function readAnswer(change: object) {
  const view = buildCombinedSchema({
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

it("keeps the words of an outcome whose visual it cannot draw", () => {
  const visual = { kind: "map", caption: "Where requests go" };
  const outcome = readOutcome({ visual });
  expect(outcome?.title).toBe("Refresh");
  expect(outcome).not.toHaveProperty("visual");
});

it("reads an unknown tone as neutral and an unknown change as none", () => {
  const row = { label: "Poll", result: "Sooner", tone: "urgent" };
  const results = { kind: "results", caption: "Every poll", rows: [row] };
  expect(readOutcome({ visual: results })?.visual).toEqual({
    ...results,
    rows: [{ ...row, tone: "neutral" }],
  });
  const entry = { text: "Poll", change: "moved" };
  const sides = { before: [entry], after: [entry] };
  const comparison = { kind: "comparison", caption: "Every poll", ...sides };
  expect(readOutcome({ visual: comparison })?.visual).toMatchObject({
    before: [{ text: "Poll" }],
  });
});
