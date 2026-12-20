import type { CombinedResult, CombinedHistoryResponse } from "contract";
import type { Equals } from "types/utils";
import type { z } from "zod/v4";
import { expect, it } from "vitest";
import type { CombinedView, CombinedAttempt } from "./types";
import type {
  buildCombinedSchema,
  attemptSchema,
  buildHistorySchema,
  buildEvidenceSchema,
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
