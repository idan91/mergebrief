import { ExplanationViewStates } from "contract";
import { ExplanationAttemptStates } from "types/explanation";
import { describe, expect, it } from "vitest";

import { makeExplanationResult } from "../test-utils/fixtures";
import {
  ExplanationStates,
  type ExplanationAttempt,
  type ExplanationView,
} from "./types";
import { deriveExplanation, isExplained, mayArrive } from "./utils";

const STARTED_AT = "2026-12-20T12:00:00.000Z";
const SPAN = { base: "a".repeat(40), head: "b".repeat(40) };
const OFFERED: ExplanationView = {
  state: ExplanationViewStates.ORDINARY_ONLY,
  enabled: true,
  canRequest: true,
};
const { OFF, NONE, OUTDATED, CURRENT } = ExplanationStates;
const result = makeExplanationResult(SPAN, STARTED_AT);

function makeAttempt(state: ExplanationAttempt["state"]): ExplanationAttempt {
  return { id: "4", state, startedAt: STARTED_AT, elapsedMs: 3000 };
}

const running = makeAttempt(ExplanationAttemptStates.DISPATCHING);
const failed = makeAttempt(ExplanationAttemptStates.FAILED);

describe("deriveExplanation", () => {
  it.each`
    held                                     | change                                                           | explanation
    ${"nothing"}                             | ${{}}                                                            | ${NONE}
    ${"a run under way"}                     | ${{ attempt: running }}                                          | ${NONE}
    ${"a failed run"}                        | ${{ attempt: failed }}                                           | ${NONE}
    ${"an older explanation"}                | ${{ state: ExplanationViewStates.HISTORICAL }}                   | ${OUTDATED}
    ${"an older one and a run under way"}    | ${{ state: ExplanationViewStates.HISTORICAL, attempt: running }} | ${OUTDATED}
    ${"the current explanation"}             | ${{ state: ExplanationViewStates.CURRENT, result }}              | ${CURRENT}
    ${"a run, but explanations turned off"}  | ${{ attempt: running, enabled: false }}                          | ${OFF}
    ${"a result, but explanations disabled"} | ${{ state: ExplanationViewStates.DISABLED, result }}             | ${OFF}
  `("reads $explanation from $held", ({ change, explanation }) => {
    expect(deriveExplanation({ ...OFFERED, ...change })).toBe(explanation);
  });
});

it.each`
  state       | explained | arriving
  ${OFF}      | ${false}  | ${false}
  ${NONE}     | ${false}  | ${true}
  ${OUTDATED} | ${true}   | ${true}
  ${CURRENT}  | ${true}   | ${false}
`(
  "with $state leads the page: $explained",
  ({ state, explained, arriving }) => {
    expect(isExplained(state)).toBe(explained);
    expect(mayArrive(state)).toBe(arriving);
  },
);
