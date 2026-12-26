import type { CombinedAnswer, CombinedAttemptStates } from "types/combined";
import type { ValueOf } from "types/utils";
import { CombinedRequestErrors } from "../combined-request/types";

export const CombinedCompletionReasons = {
  ...CombinedRequestErrors,
  TIMEOUT: "timeout",
  UNAVAILABLE: "unavailable",
  PROVIDER: "provider",
  VALIDATION: "validation",
  BUDGET: "budget",
} as const;
export type CombinedCompletionReason = ValueOf<
  typeof CombinedCompletionReasons
>;

interface CombinedRun {
  readonly runId: string;
  readonly usage?: {
    readonly inputTokens: number;
    readonly outputTokens: number;
    readonly reasoningTokens?: number;
  };
  readonly billedMicros?: number | bigint;
}

interface FailedCompletion {
  readonly state: typeof CombinedAttemptStates.FAILED;
  readonly reason: CombinedCompletionReason;
}

export type CombinedCompletion =
  | (FailedCompletion & { readonly runId?: never })
  | (CombinedRun &
      (
        | FailedCompletion
        | {
            readonly state: typeof CombinedAttemptStates.COMPLETED;
            readonly answer: CombinedAnswer;
          }
        | {
            readonly state: typeof CombinedAttemptStates.UNCERTAIN;
            readonly reason?: CombinedCompletionReason;
          }
      ));
