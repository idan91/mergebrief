import { AnswerFailures } from "brief-core/combined-answer";
import type {
  CombinedAnswer,
  CombinedAttemptState,
  CombinedAttemptStates,
} from "types/combined";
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

/** Why an answer was refused. The attempt row keeps it, and a caller reads `validation` instead. */
export const CombinedRejections = {
  ...AnswerFailures,
  UNSTORABLE_ANSWER: "unstorable-answer",
  WRONG_REVISION: "wrong-revision",
} as const;
export type CombinedRejection = ValueOf<typeof CombinedRejections>;

export type CombinedFailure = CombinedCompletionReason | CombinedRejection;

/** How an attempt ended on its row, which may be a failure the caller did not name. */
export interface FinishedCombined {
  readonly state: CombinedAttemptState;
  readonly failure?: CombinedFailure;
}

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
  readonly reason: CombinedFailure;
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
            readonly reason?: CombinedFailure;
          }
      ));
