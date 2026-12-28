import type { Result, ValueOf } from "types/utils";
import type { z } from "zod/v4";
import type {
  explanationPolicySchema,
  explanationRouteSchema,
} from "./schemas";

export const ExplanationModes = {
  OFF: "off",
  ON_DEMAND: "on-demand",
  AUTOMATIC: "automatic",
} as const;
export type ExplanationMode = ValueOf<typeof ExplanationModes>;

export type ExplanationPolicy = z.infer<typeof explanationPolicySchema>;
export type ExplanationPolicyRoute = z.infer<typeof explanationRouteSchema>;

export const ExplanationRefusals = {
  DISABLED: "disabled",
  UNAVAILABLE: "unavailable",
  INPUT_LIMIT: "input-limit",
} as const;
export type ExplanationRefusal = ValueOf<typeof ExplanationRefusals>;

/** What a covered repository gets while the feature is on. */
export interface EffectiveExplanationPolicy {
  readonly mode: Exclude<ExplanationMode, typeof ExplanationModes.OFF>;
  readonly allRepositories: boolean;
  /** Absent while the brief generator it follows cannot be read. */
  readonly route?: ExplanationPolicyRoute;
}

export interface PolicyRepository {
  readonly repoId: string;
  readonly installed: boolean;
}

export interface ExplanationQuote {
  readonly inputTokens: number;
  /** Of each request. */
  readonly maxOutputTokens: number;
  /** Of the whole explanation. */
  readonly timeoutMs: number;
}
export type ExplanationQuoteResult = Result<
  ExplanationQuote,
  ExplanationRefusal
>;
