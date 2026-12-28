import type { AnswerFailure } from "brief-core/explanation-answer";
import {
  ExplanationDispatches,
  ExplanationFailureReasons,
  type ExplanationFailure,
  type ExplanationFailureReason,
} from "generators/explanation";
import type { ExplanationAnswer } from "types/explanation";
import { findOutputSecret } from "../../generate/logic/output-secret";
import type {
  ExplanationCallFailure,
  ExplanationCallResult,
  ExplanationSplitCalls,
} from "./types";

const finalReasons = new Set<ExplanationFailureReason | AnswerFailure>([
  ExplanationFailureReasons.CANCELLED,
  ExplanationFailureReasons.OUTPUT_SECRET,
]);

interface FailedCall {
  readonly ok: false;
  readonly error: ExplanationCallFailure;
}

/** A call that was answered, with an answer that cannot be used. */
export function failAnswered(
  reason: ExplanationFailureReason | AnswerFailure,
  final: boolean = finalReasons.has(reason),
): FailedCall {
  const dispatch = ExplanationDispatches.TERMINAL;
  return { ok: false, error: { outcome: { dispatch, reason }, final } };
}

/** The repository may no longer be read. */
export const ACCESS_LOST = failAnswered(
  ExplanationFailureReasons.UNAVAILABLE,
  true,
);

/** A call that got no answer. Its usage is counted where it was sent. */
export function failSent({ dispatch, reason }: ExplanationFailure): FailedCall {
  const final = finalReasons.has(reason);
  return { ok: false, error: { outcome: { dispatch, reason }, final } };
}

export function guardAnswer(
  answer: ExplanationAnswer,
  { secrets }: Pick<ExplanationSplitCalls, "secrets">,
): ExplanationCallResult {
  return findOutputSecret(answer, secrets)
    ? failAnswered(ExplanationFailureReasons.OUTPUT_SECRET)
    : { ok: true, value: answer };
}
