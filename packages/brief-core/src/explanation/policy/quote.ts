import {
  EXPLANATION_INPUT_TOKENS,
  EXPLANATION_OUTPUT_TOKENS,
  EXPLANATION_TIMEOUT_MS,
  SPLIT_EXPLANATION_TIMEOUT_MS,
} from "./consts";
import {
  ExplanationRefusals,
  type ExplanationQuoteResult,
  type EffectiveExplanationPolicy,
} from "./types";

/** The runs an explanation needs: one, or one for each part and one to join them. */
export function countExplanationRuns(parts = 1): number {
  const splitRuns = parts + 1;
  return parts > 1 ? splitRuns : 1;
}

/** `inputTokens` is the sum over the parts. Use for both a non-binding estimate and the final check under the dispatch lock. */
export function quoteExplanation(
  policy: EffectiveExplanationPolicy | undefined,
  inputTokens: number,
  parts = 1,
): ExplanationQuoteResult {
  if (!policy) {
    return { ok: false, error: ExplanationRefusals.DISABLED };
  }
  const measured = Number.isSafeInteger(inputTokens) && inputTokens > 0;
  if (!policy.route || !measured) {
    return { ok: false, error: ExplanationRefusals.UNAVAILABLE };
  }
  const maxTokens = EXPLANATION_INPUT_TOKENS * parts;
  if (inputTokens > maxTokens) {
    return { ok: false, error: ExplanationRefusals.INPUT_LIMIT };
  }
  return {
    ok: true,
    value: {
      inputTokens,
      maxOutputTokens: EXPLANATION_OUTPUT_TOKENS,
      timeoutMs:
        parts > 1 ? SPLIT_EXPLANATION_TIMEOUT_MS : EXPLANATION_TIMEOUT_MS,
    },
  };
}
