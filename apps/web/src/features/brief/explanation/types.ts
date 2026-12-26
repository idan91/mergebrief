import type { ExplanationAttemptResponse, ExplanationResponse } from "contract";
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

export interface ExplanationScope extends SessionWriteTarget {
  readonly viewerId: string;
}

export interface ExplanationAttempt extends Omit<
  ExplanationAttemptResponse,
  "state" | "disposition"
> {
  readonly disposition?:
    | NonNullable<ExplanationAttemptResponse["disposition"]>
    | UnknownValue;
  readonly state: ExplanationAttemptResponse["state"] | UnknownValue;
}

export interface ExplanationView extends Omit<
  ExplanationResponse,
  "state" | "attempt"
> {
  readonly state: ExplanationResponse["state"] | UnknownValue;
  readonly attempt?: ExplanationAttempt;
}
