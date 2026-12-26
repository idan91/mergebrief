import { isSubscriptionProvider } from "./subscription";
import { SCOPES, TOKENS_PER_RATE } from "./consts";
import { combinedRequestSchema } from "./schemas";
import {
  CombinedRefusals,
  type CombinedMeter,
  type CombinedQuoteResult,
  type CombinedRequest,
  type CombinedTariff,
  type EffectiveCombinedPolicy,
} from "./types";

/** No cache discount. Round the whole charge upwards before comparing to the ledger. */
function estimateMicros(
  tariff: CombinedTariff,
  inputTokens: number,
  outputTokens: number,
) {
  const input = BigInt(inputTokens) * BigInt(tariff.inputMicrosPerMillion);
  const output = BigInt(outputTokens) * BigInt(tariff.outputMicrosPerMillion);
  return Number((input + output + TOKENS_PER_RATE - 1n) / TOKENS_PER_RATE);
}

function fitsDaily(
  policy: EffectiveCombinedPolicy,
  meter: CombinedMeter,
  tokens: number,
  micros: number | undefined,
) {
  return SCOPES.every((scope) => {
    const used = meter[scope];
    const cap = policy.daily[scope];
    if (used.runs >= cap.runs || tokens > cap.tokens - used.tokens) {
      return false;
    }
    if (micros === undefined) {
      // Older approvals required a positive cost allowance even without a price.
      return policy.useSharedBudget !== undefined || used.micros < cap.micros;
    }
    return micros <= cap.micros - used.micros;
  });
}

/** Use for both a non-binding estimate and the final check under the dispatch lock. */
export function quoteCombined(
  policy: EffectiveCombinedPolicy | undefined,
  request: CombinedRequest,
): CombinedQuoteResult {
  if (!policy?.display) {
    return { ok: false, error: CombinedRefusals.DISABLED };
  }
  const parsed = combinedRequestSchema.safeParse(request);
  if (!parsed.success) {
    return { ok: false, error: CombinedRefusals.UNAVAILABLE };
  }
  const { transport, meter, update, inputTokens } = parsed.data;
  if (!(update ? policy.updates : policy.initial)) {
    return { ok: false, error: CombinedRefusals.DISABLED };
  }
  const { route } = policy;
  if (
    transport.provider !== route.provider ||
    transport.model !== route.model ||
    transport.effort !== route.effort ||
    transport.subscription !== isSubscriptionProvider(route.provider)
  ) {
    return { ok: false, error: CombinedRefusals.UNAVAILABLE };
  }
  if (
    !transport.singleAttempt ||
    (!transport.inclusiveOutput && !transport.subscription) ||
    !transport.hardDeadline
  ) {
    return { ok: false, error: CombinedRefusals.UNAVAILABLE };
  }
  const { limits, tariff } = policy;
  const ceiling = transport.limits;
  if (inputTokens > Math.min(limits.inputTokens, ceiling.inputTokens)) {
    return { ok: false, error: CombinedRefusals.INPUT_LIMIT };
  }
  const maxOutputTokens = policy.answerTokens + policy.reasoningTokens;
  if (maxOutputTokens > Math.min(limits.outputTokens, ceiling.outputTokens)) {
    return { ok: false, error: CombinedRefusals.OUTPUT_LIMIT };
  }
  const totalTokens = inputTokens + maxOutputTokens;
  if (totalTokens > Math.min(limits.totalTokens, ceiling.totalTokens)) {
    return { ok: false, error: CombinedRefusals.TOTAL_LIMIT };
  }
  if (transport.subscription ? !policy.allowUnpricedSubscription : !tariff) {
    return { ok: false, error: CombinedRefusals.PRICE_UNKNOWN };
  }
  const reservedMicros = tariff
    ? estimateMicros(tariff, inputTokens, maxOutputTokens)
    : undefined;
  if (!fitsDaily(policy, meter, totalTokens, reservedMicros)) {
    return { ok: false, error: CombinedRefusals.BUDGET };
  }
  const timeoutMs = Math.min(limits.timeoutMs, ceiling.timeoutMs);
  const quote = { inputTokens, maxOutputTokens, totalTokens, timeoutMs };
  return {
    ok: true,
    value: reservedMicros === undefined ? quote : { ...quote, reservedMicros },
  };
}
