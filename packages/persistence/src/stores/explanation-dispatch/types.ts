import type { Result, ValueOf } from "types/utils";

export const ExplanationDispatchRefusals = {
  REFUSED: "refused",
  BUDGET: "budget",
} as const;
export type ExplanationDispatchRefusal = ValueOf<
  typeof ExplanationDispatchRefusals
>;

/** The committed run id, held by the one caller that may send. */
export type ExplanationDispatchResult = Result<
  string,
  ExplanationDispatchRefusal
>;
