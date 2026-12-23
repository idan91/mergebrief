import type { CombinedAttemptResponse, CombinedResponse } from "contract";
import type { SessionWriteTarget } from "@web/features/review/session";
import type { UnknownValue } from "@web/utils/open-enum/types";
import type { ValueOf } from "types/utils";

/** Which explanation the page holds; the page picks its layout by it. */
export const ExplanationStates = {
  /** None, and none can arrive. */
  OFF: "off",
  /** None yet: not asked for, being written or failed. */
  NONE: "none",
  OUTDATED: "outdated",
  CURRENT: "current",
} as const;
export type ExplanationState = ValueOf<typeof ExplanationStates>;

export interface CombinedScope extends SessionWriteTarget {
  readonly viewerId: string;
}

export interface CombinedAttempt extends Omit<
  CombinedAttemptResponse,
  "state" | "disposition"
> {
  readonly disposition?:
    | NonNullable<CombinedAttemptResponse["disposition"]>
    | UnknownValue;
  readonly state: CombinedAttemptResponse["state"] | UnknownValue;
}

export interface CombinedView extends Omit<
  CombinedResponse,
  "state" | "attempt"
> {
  readonly state: CombinedResponse["state"] | UnknownValue;
  readonly attempt?: CombinedAttempt;
}
