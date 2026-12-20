import type { Result, ValueOf } from "types/utils";
import type { z } from "zod/v4";
import type { combinedPolicySchema, combinedRequestSchema } from "./schemas";

export type CombinedPolicy = z.infer<typeof combinedPolicySchema>;
export type CombinedRequest = z.infer<typeof combinedRequestSchema>;
export type CombinedMeter = CombinedRequest["meter"];
export type CombinedLimits = CombinedPolicy["limits"];
export type CombinedUsage = CombinedMeter["instance"];
export type CombinedTariff = NonNullable<CombinedPolicy["tariff"]>;

export const CombinedRefusals = {
  DISABLED: "disabled",
  UNAVAILABLE: "unavailable",
  INPUT_LIMIT: "input-limit",
  OUTPUT_LIMIT: "output-limit",
  TOTAL_LIMIT: "total-limit",
  BUDGET: "budget",
  PRICE_UNKNOWN: "price-unknown",
} as const;
export type CombinedRefusal = ValueOf<typeof CombinedRefusals>;

export type EffectiveCombinedPolicy = Omit<CombinedPolicy, "repositories">;
export interface CombinedQuote {
  readonly inputTokens: number;
  readonly maxOutputTokens: number;
  readonly totalTokens: number;
  readonly timeoutMs: number;
  /** Absent only for an explicitly permitted unpriced subscription. */
  readonly reservedMicros?: number;
}
export type CombinedQuoteResult = Result<CombinedQuote, CombinedRefusal>;
