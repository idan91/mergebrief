import {
  CombinedCompletionReasons,
  CombinedRejections,
  type CombinedCompletionReason,
  type CombinedFailure,
} from "./types";

const reasons = Object.values(CombinedCompletionReasons);
const rejections = Object.values(CombinedRejections);

/** The text itself only when it is one of ours: a provider's own message may quote private code. */
export function readFailure(text: string | null): CombinedFailure | undefined {
  return [...reasons, ...rejections].find((known) => known === text);
}

/** What a caller is told: every refused answer is one reason to them. */
export function readPublicReason(
  text: string | null,
): CombinedCompletionReason | undefined {
  const refused = rejections.some((known) => known === text);
  return refused
    ? CombinedCompletionReasons.VALIDATION
    : reasons.find((known) => known === text);
}
