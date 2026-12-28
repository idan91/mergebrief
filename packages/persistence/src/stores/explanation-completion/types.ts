import { AnswerFailures } from "brief-core/explanation-answer";
import type {
  ExplanationAnswer,
  ExplanationAttemptState,
  ExplanationAttemptStates,
} from "types/explanation";
import type { ValueOf } from "types/utils";
import { ExplanationRequestErrors } from "../explanation-request/types";

export const ExplanationCompletionReasons = {
  ...ExplanationRequestErrors,
  TIMEOUT: "timeout",
  UNAVAILABLE: "unavailable",
  PROVIDER: "provider",
  VALIDATION: "validation",
  BUDGET: "budget",
  INPUT_LIMIT: "input-limit",
  SETTINGS_CHANGED: "settings-changed",
} as const;
export type ExplanationCompletionReason = ValueOf<
  typeof ExplanationCompletionReasons
>;

/** Why an answer was refused. The attempt row keeps it, and a caller reads `validation` instead. */
export const ExplanationRejections = {
  ...AnswerFailures,
  UNSTORABLE_ANSWER: "unstorable-answer",
  WRONG_REVISION: "wrong-revision",
} as const;
export type ExplanationRejection = ValueOf<typeof ExplanationRejections>;

export type ExplanationFailure =
  | ExplanationCompletionReason
  | ExplanationRejection;

/** How an attempt ended on its row, which may be a failure the caller did not name. */
export interface FinishedExplanation {
  readonly state: ExplanationAttemptState;
  readonly failure?: ExplanationFailure;
}

interface ExplanationRun {
  readonly runId: string;
  readonly usage?: {
    readonly inputTokens: number;
    readonly outputTokens: number;
    readonly reasoningTokens?: number;
  };
}

interface FailedCompletion {
  readonly state: typeof ExplanationAttemptStates.FAILED;
  readonly reason: ExplanationFailure;
}

export type ExplanationCompletion =
  | (FailedCompletion & { readonly runId?: never })
  | (ExplanationRun &
      (
        | FailedCompletion
        | {
            readonly state: typeof ExplanationAttemptStates.COMPLETED;
            readonly answer: ExplanationAnswer;
          }
        | {
            readonly state: typeof ExplanationAttemptStates.UNCERTAIN;
            readonly reason?: ExplanationFailure;
          }
      ));
