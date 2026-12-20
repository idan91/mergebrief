import {
  isGeneratorRowUnreadable,
  readGeneratorSettings,
} from "generators/generator-settings";
import {
  DEFAULT_ANTHROPIC_MODEL,
  CODEX_DEFAULT_MODEL_TOKEN,
  CURSOR_DEFAULT_MODEL_TOKEN,
} from "generators/generator-config";
import {
  Providers,
  Efforts,
  type Provider,
  type Effort,
} from "types/generator-config";
import { combinedPolicySchema } from "./schemas";
import { isSubscriptionProvider } from "./subscription";
import type { CombinedPolicy } from "./types";

interface Choice {
  provider: Provider;
  model?: string | undefined;
  effort?: Effort | undefined;
}

function defaultModel(provider: Provider) {
  switch (provider) {
    case Providers.CLAUDE_CODE:
    case Providers.ANTHROPIC:
      return DEFAULT_ANTHROPIC_MODEL;
    case Providers.CODEX:
      return CODEX_DEFAULT_MODEL_TOKEN;
    case Providers.CURSOR:
      return CURSOR_DEFAULT_MODEL_TOKEN;
    default:
      return undefined;
  }
}

export function generatorRoute(
  choice: Choice | undefined,
): CombinedPolicy["route"] | undefined {
  if (!choice) {
    return undefined;
  }
  const route = {
    provider: choice.provider,
    model: choice.model ?? defaultModel(choice.provider),
    effort: choice.effort ?? Efforts.MEDIUM,
  };
  return combinedPolicySchema.shape.route.safeParse(route).data;
}

export function readGeneratorRoute(settings: ReadonlyMap<string, unknown>) {
  const reading = readGeneratorSettings(settings);
  return isGeneratorRowUnreadable(reading)
    ? undefined
    : generatorRoute(reading.values);
}

/** The stored route records which model the operator priced. It never substitutes for an unreadable generator. */
export function resolveCombinedPolicy(
  policy: CombinedPolicy,
  settings: ReadonlyMap<string, unknown>,
): CombinedPolicy {
  if (!policy.useGenerator) {
    return policy;
  }
  const route = readGeneratorRoute(settings);
  if (!route) {
    return { ...policy, initial: false, updates: false };
  }
  const sameModel =
    route.provider === policy.route.provider &&
    route.model === policy.route.model;
  if (sameModel) {
    return { ...policy, route };
  }
  const local =
    isSubscriptionProvider(route.provider) &&
    isSubscriptionProvider(policy.route.provider);
  const approved = local && policy.allowUnpricedSubscription && !policy.tariff;
  if (approved) {
    return { ...policy, route };
  }
  const { tariff: _tariff, ...rest } = policy;
  return {
    ...rest,
    route,
    initial: false,
    updates: false,
    allowUnpricedSubscription: false,
  };
}
