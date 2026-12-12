import type { ConfigValueView, InstanceConfigKeyView } from "contract";
import {
  DEFAULT_CLAUDE_COMMAND,
  DEFAULT_CODEX_COMMAND,
  DEFAULT_CURSOR_COMMAND,
  Providers,
  type GeneratorConfig,
} from "generators/generator-config";
import {
  InstanceConfigKeys,
  type InstanceConfigKey,
} from "types/instance-config";
import {
  describeKey,
  toAddress,
  toOptional,
  toOptionNames,
  toScalar,
  type KeyContext,
} from "./values";

const GENERATOR_PATH = "generator";

type HarnessProvider =
  | typeof Providers.CLAUDE_CODE
  | typeof Providers.CODEX
  | typeof Providers.CURSOR;
type HarnessConfig = Extract<GeneratorConfig, { provider: HarnessProvider }>;
type OpenRouterConfig = Extract<
  GeneratorConfig,
  { provider: typeof Providers.OPENROUTER }
>;

const DEFAULT_COMMANDS: Readonly<Record<HarnessProvider, string>> = {
  [Providers.CLAUDE_CODE]: DEFAULT_CLAUDE_COMMAND,
  [Providers.CODEX]: DEFAULT_CODEX_COMMAND,
  [Providers.CURSOR]: DEFAULT_CURSOR_COMMAND,
};

function toOptionalScalar(
  value: string | number | boolean | undefined,
): ConfigValueView | undefined {
  return toOptional(value, toScalar);
}

/**
 * Generator: the keys the configured provider reads. A default owned by
 * the generation engine is not known here, so a key the file leaves unset
 * carries no value.
 */
export function describeGeneratorKeys(
  context: KeyContext,
  generator: GeneratorConfig,
): readonly InstanceConfigKeyView[] {
  const describe = (
    key: InstanceConfigKey,
    field: string,
    value?: ConfigValueView,
  ): InstanceConfigKeyView =>
    describeKey(context, key, `${GENERATOR_PATH}.${field}`, value);

  return [
    describe(
      InstanceConfigKeys.PROVIDER,
      "provider",
      toScalar(generator.provider),
    ),
    describe(
      InstanceConfigKeys.MODEL,
      "model",
      toOptionalScalar(generator.model),
    ),
    describe(
      InstanceConfigKeys.EFFORT,
      "effort",
      toOptionalScalar(generator.effort),
    ),
    describe(
      InstanceConfigKeys.FULL_REGENERATION,
      "fullRegeneration",
      toOptionalScalar(generator.fullRegeneration),
    ),
    ...describeProviderKeys(context, generator),
    describe(
      InstanceConfigKeys.DETAIL_CONCURRENCY,
      "detailConcurrency",
      toOptionalScalar(generator.detailConcurrency),
    ),
    describe(
      InstanceConfigKeys.HUGE_SPAN_RATIO,
      "hugeSpanRatio",
      toOptionalScalar(generator.hugeSpanRatio),
    ),
    describe(
      InstanceConfigKeys.REVISION_NARRATIVE,
      "revisionNarrative",
      toOptionalScalar(generator.revisionNarrative),
    ),
    describe(
      InstanceConfigKeys.FORCE_MULTI_CALL,
      "forceMultiCall",
      toOptionalScalar(generator.forceMultiCall),
    ),
  ];
}

function describeProviderKeys(
  context: KeyContext,
  generator: GeneratorConfig,
): readonly InstanceConfigKeyView[] {
  switch (generator.provider) {
    case Providers.ANTHROPIC:
    case Providers.OPENAI:
      return [
        describeKey(
          context,
          InstanceConfigKeys.BASE_URL,
          `${GENERATOR_PATH}.baseUrl`,
          toOptional(generator.baseUrl, toAddress),
        ),
      ];
    case Providers.OPENROUTER:
      return describeOpenRouterKeys(context, generator);
    case Providers.CLAUDE_CODE:
    case Providers.CODEX:
    case Providers.CURSOR:
      return describeHarnessKeys(context, generator);
  }
}

function describeOpenRouterKeys(
  context: KeyContext,
  generator: OpenRouterConfig,
): readonly InstanceConfigKeyView[] {
  return [
    describeKey(
      context,
      InstanceConfigKeys.PROVIDER_ROUTING,
      `${GENERATOR_PATH}.providerRouting`,
      toOptional(generator.providerRouting, toOptionNames),
    ),
    describeKey(
      context,
      InstanceConfigKeys.REFERER,
      `${GENERATOR_PATH}.referer`,
      toOptional(generator.referer, toAddress),
    ),
    describeKey(
      context,
      InstanceConfigKeys.TITLE,
      `${GENERATOR_PATH}.title`,
      toOptional(generator.title, toScalar),
    ),
  ];
}

function describeHarnessKeys(
  context: KeyContext,
  generator: HarnessConfig,
): readonly InstanceConfigKeyView[] {
  const timeouts = generator.timeouts ?? {};
  const timeout = (
    key: InstanceConfigKey,
    field: "hardMs" | "inactivityMs" | "killGraceMs",
  ): InstanceConfigKeyView =>
    describeKey(
      context,
      key,
      `${GENERATOR_PATH}.timeouts.${field}`,
      toOptional(timeouts[field], toScalar),
    );
  return [
    describeKey(
      context,
      InstanceConfigKeys.COMMAND,
      `${GENERATOR_PATH}.command`,
      toScalar(generator.command ?? DEFAULT_COMMANDS[generator.provider]),
    ),
    timeout(InstanceConfigKeys.HARD_TIMEOUT, "hardMs"),
    timeout(InstanceConfigKeys.INACTIVITY_TIMEOUT, "inactivityMs"),
    timeout(InstanceConfigKeys.KILL_GRACE, "killGraceMs"),
  ];
}
