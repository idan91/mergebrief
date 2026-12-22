import {
  COMBINED_INPUT_TOKENS,
  COMBINED_OUTPUT_TOKENS,
  COMBINED_TIMEOUT_MS,
} from "./consts";
import {
  CombinedRefusals,
  type CombinedQuoteResult,
  type EffectiveCombinedPolicy,
} from "./types";

/** Use for both a non-binding estimate and the final check under the dispatch lock. */
export function quoteCombined(
  policy: EffectiveCombinedPolicy | undefined,
  inputTokens: number,
): CombinedQuoteResult {
  if (!policy) {
    return { ok: false, error: CombinedRefusals.DISABLED };
  }
  const measured = Number.isSafeInteger(inputTokens) && inputTokens > 0;
  if (!policy.route || !measured) {
    return { ok: false, error: CombinedRefusals.UNAVAILABLE };
  }
  if (inputTokens > COMBINED_INPUT_TOKENS) {
    return { ok: false, error: CombinedRefusals.INPUT_LIMIT };
  }
  return {
    ok: true,
    value: {
      inputTokens,
      maxOutputTokens: COMBINED_OUTPUT_TOKENS,
      timeoutMs: COMBINED_TIMEOUT_MS,
    },
  };
}
