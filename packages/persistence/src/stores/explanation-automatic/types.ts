import type { Result, ValueOf } from "types/utils";
import { ExplanationDispatchRefusals } from "../explanation-dispatch/types";
import {
  ExplanationRequestErrors,
  type ExplanationReceipt,
} from "../explanation-request/types";

export const AutomaticRefusals = {
  ...ExplanationRequestErrors,
  DUPLICATE: "duplicate",
  BUDGET: ExplanationDispatchRefusals.BUDGET,
} as const;
export type AutomaticRefusal = ValueOf<typeof AutomaticRefusals>;

export type AutomaticExplanationResult = Result<
  ExplanationReceipt,
  AutomaticRefusal
>;
