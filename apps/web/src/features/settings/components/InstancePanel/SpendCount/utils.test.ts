import { describe, expect, it } from "vitest";

import { CountTailKeys } from "./types";
import { deriveCountTail } from "./utils";

describe("deriveCountTail", () => {
  it.each([
    { startedRuns: 37, tail: { key: CountTailKeys.REMAINING, runs: 13 } },
    { startedRuns: 50, tail: { key: CountTailKeys.REMAINING, runs: 0 } },
    { startedRuns: 53, tail: { key: CountTailKeys.PAST_CAP, runs: 3 } },
  ])(
    "says $startedRuns of 50 as $tail.runs with $tail.key",
    ({ startedRuns, tail }) => {
      expect(deriveCountTail(startedRuns, 50)).toEqual(tail);
    },
  );
});
