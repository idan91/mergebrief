import {
  ExplanationCompletionReasons,
  ExplanationRejections,
  type ExplanationCompletionReason,
  type ExplanationFailure,
} from "./types";

const reasons = Object.values(ExplanationCompletionReasons);
const rejections = Object.values(ExplanationRejections);

/** The text itself only when it is one of ours: a provider's own message may quote private code. */
export function readFailure(
  text: string | null,
): ExplanationFailure | undefined {
  return [...reasons, ...rejections].find((known) => known === text);
}

/** What a caller is told: every refused answer is one reason to them. */
export function readPublicReason(
  text: string | null,
): ExplanationCompletionReason | undefined {
  const refused = rejections.some((known) => known === text);
  return refused
    ? ExplanationCompletionReasons.VALIDATION
    : reasons.find((known) => known === text);
}
