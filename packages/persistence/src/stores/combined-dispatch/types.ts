import type { Result, ValueOf } from "types/utils";

export const CombinedDispatchRefusals = {
  REFUSED: "refused",
  BUDGET: "budget",
} as const;
export type CombinedDispatchRefusal = ValueOf<typeof CombinedDispatchRefusals>;

/** The committed run id, held by the one caller that may send. */
export type CombinedDispatchResult = Result<string, CombinedDispatchRefusal>;
