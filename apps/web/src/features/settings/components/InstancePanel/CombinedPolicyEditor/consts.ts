import type { CombinedPolicy } from "brief-core/combined-policy";
import { CombinedModels } from "types/combined";
import { Providers, Efforts } from "types/generator-config";

const ZERO = { runs: 0, tokens: 0, micros: 0 };
export const DISABLED_POLICY: CombinedPolicy = {
  display: false,
  initial: false,
  updates: false,
  route: {
    provider: Providers.OPENAI,
    model: CombinedModels.ASTRA,
    effort: Efforts.MEDIUM,
  },
  limits: {
    inputTokens: 6000,
    outputTokens: 4000,
    totalTokens: 10000,
    timeoutMs: 15000,
  },
  answerTokens: 2000,
  reasoningTokens: 2000,
  allowUnpricedSubscription: false,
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
export const USAGE = ["runs", "tokens", "micros"] as const;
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
