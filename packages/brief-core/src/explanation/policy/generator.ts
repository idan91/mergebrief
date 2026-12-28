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
import { explanationRouteSchema } from "./schemas";
import type { ExplanationPolicyRoute } from "./types";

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
): ExplanationPolicyRoute | undefined {
  if (!choice) {
    return undefined;
  }
  const route = {
    provider: choice.provider,
    model: choice.model ?? defaultModel(choice.provider),
    effort: choice.effort ?? Efforts.MEDIUM,
  };
  return explanationRouteSchema.safeParse(route).data;
}

export function readGeneratorRoute(settings: ReadonlyMap<string, unknown>) {
  const reading = readGeneratorSettings(settings);
  return isGeneratorRowUnreadable(reading)
    ? undefined
    : generatorRoute(reading.values);
}
