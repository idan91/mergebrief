import type { CombinedPolicy } from "brief-core/combined-policy";
import { Providers } from "types/generator-config";

const ZERO = { runs: 0, tokens: 0, micros: 0 };
export const PROVIDER_OPTIONS = Object.values(Providers).map((provider) => ({
  provider,
}));
export const DISABLED_POLICY: Omit<CombinedPolicy, "route"> = {
  display: false,
  initial: false,
  updates: false,
  limits: {
    inputTokens: 128_000,
    outputTokens: 16_000,
    totalTokens: 144_000,
    timeoutMs: 300_000,
  },
  answerTokens: 8_000,
  reasoningTokens: 8_000,
  allowUnpricedSubscription: false,
  useSharedBudget: true,
  daily: {
    instance: ZERO,
    repository: ZERO,
    caller: ZERO,
    pullRequest: ZERO,
    provider: ZERO,
  },
  repositories: [],
};
export const PERMISSIONS = ["display", "initial", "updates"] as const;
export const LIMITS = [
  "inputTokens",
  "outputTokens",
  "totalTokens",
  "timeoutMs",
] as const;
export const RESERVES = ["answerTokens", "reasoningTokens"] as const;
export const PRICES = [
  "inputMicrosPerMillion",
  "outputMicrosPerMillion",
] as const;
export const UNPRICED_USAGE = ["runs", "tokens"] as const;
export const USAGE = [...UNPRICED_USAGE, "micros"] as const;
export const SCOPES = [
  "instance",
  "repository",
  "caller",
  "pullRequest",
  "provider",
] as const;
export const EMPTY_PRICES = {
  inputMicrosPerMillion: "",
  outputMicrosPerMillion: "",
};
