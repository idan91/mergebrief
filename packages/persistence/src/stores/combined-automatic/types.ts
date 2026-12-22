import type { Result, ValueOf } from "types/utils";
import { CombinedDispatchRefusals } from "../combined-dispatch/types";
import {
  CombinedRequestErrors,
  type CombinedReceipt,
} from "../combined-request/types";

export const AutomaticRefusals = {
  ...CombinedRequestErrors,
  DUPLICATE: "duplicate",
  BUDGET: CombinedDispatchRefusals.BUDGET,
} as const;
export type AutomaticRefusal = ValueOf<typeof AutomaticRefusals>;

export type AutomaticCombinedResult = Result<CombinedReceipt, AutomaticRefusal>;
