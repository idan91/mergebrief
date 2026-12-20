import type { CombinedAttemptResponse, CombinedResponse } from "contract";
import type { SessionWriteTarget } from "@web/features/review/session/writes";
import type { UnknownValue } from "@web/utils/open-enum/types";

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
