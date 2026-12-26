import type { Result, ValueOf } from "types/utils";
import type { z } from "zod/v4";
import type { combinedPolicySchema, combinedRouteSchema } from "./schemas";

export const CombinedModes = {
  OFF: "off",
  ON_DEMAND: "on-demand",
  AUTOMATIC: "automatic",
} as const;
export type CombinedMode = ValueOf<typeof CombinedModes>;

export type CombinedPolicy = z.infer<typeof combinedPolicySchema>;
export type CombinedPolicyRoute = z.infer<typeof combinedRouteSchema>;

export const CombinedRefusals = {
  DISABLED: "disabled",
  UNAVAILABLE: "unavailable",
  INPUT_LIMIT: "input-limit",
} as const;
export type CombinedRefusal = ValueOf<typeof CombinedRefusals>;

/** What a covered repository gets while the feature is on. */
export interface EffectiveCombinedPolicy {
  readonly mode: Exclude<CombinedMode, typeof CombinedModes.OFF>;
  readonly allRepositories: boolean;
  /** Absent while the brief generator it follows cannot be read. */
  readonly route?: CombinedPolicyRoute;
}

export interface PolicyRepository {
  readonly repoId: string;
  readonly installed: boolean;
}

export interface CombinedQuote {
  readonly inputTokens: number;
  readonly maxOutputTokens: number;
  readonly timeoutMs: number;
}
export type CombinedQuoteResult = Result<CombinedQuote, CombinedRefusal>;
