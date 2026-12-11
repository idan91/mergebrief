import type { ConfigValueView, InstanceConfigKeyView } from "contract";
import {
  DEFAULT_CLAUDE_COMMAND,
  DEFAULT_CODEX_COMMAND,
  DEFAULT_CURSOR_COMMAND,
  type GeneratorConfig,
} from "generators/generator-config";
import type {
  GeneratorSettings,
  StoredTimeouts,
} from "generators/generator-settings";
import {
  isOtherModelLine,
  isOtherProviderLine,
} from "generators/leftover-lines";
import { Providers } from "types/generator-config";
import {
  InstanceConfigKeys,
  type InstanceConfigKey,
} from "types/instance-config";
import {
  describeKey,
  describeMovedKey,
  describeStoredKey,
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

const DEFAULT_COMMANDS: Readonly<Record<HarnessProvider, string>> = {
  [Providers.CLAUDE_CODE]: DEFAULT_CLAUDE_COMMAND,
  [Providers.CODEX]: DEFAULT_CODEX_COMMAND,
  [Providers.CURSOR]: DEFAULT_CURSOR_COMMAND,
};

/**
 * The file's block while it names the stored provider: the only block whose
 * file-only keys anything reads. Absent, each of those keys is at its default.
 */
type ReadFileBlock = GeneratorConfig | undefined;

function toOptionalScalar(
  value: string | number | boolean | undefined,
): ConfigValueView | undefined {
  return toOptional(value, toScalar);
}

/** A key only the file holds: the file's while `block` is read, the default otherwise. */
function describeFileOnlyKey(
  context: KeyContext,
  key: InstanceConfigKey,
  field: string,
  block: ReadFileBlock,
  value?: ConfigValueView,
): InstanceConfigKeyView {
  const path = block === undefined ? null : `${GENERATOR_PATH}.${field}`;
  return describeKey(context, key, path, value);
}

/**
 * Generator: the keys the stored provider reads, and the CLI timers wherever
 * the instance can run a CLI provider. A key that moved to Instance settings
 * shows the database's value, and `file` gives the keys only the file holds.
 * A default owned by the generation engine is not known here, so a key left
 * unset carries no value. The provider and model carry no value while their
 * row does not parse, and name the file's line as left over only while it
 * names another than the stored one.
 */
export function describeGeneratorKeys(
  context: KeyContext,
  stored: GeneratorSettings,
  file: GeneratorConfig,
  runsCliProvider: boolean,
  isUnreadable: boolean,
): readonly InstanceConfigKeyView[] {
  const describeMoved = (
    key: InstanceConfigKey,
    field: string,
    value: string | number | boolean | undefined,
  ): InstanceConfigKeyView =>
    describeMovedKey(
      context,
      key,
      `${GENERATOR_PATH}.${field}`,
      toOptionalScalar(value),
    );

  return [
    ...describeChoiceKeys(context, stored, file, isUnreadable),
    describeMoved(InstanceConfigKeys.EFFORT, "effort", stored.effort),
    describeMoved(
      InstanceConfigKeys.FULL_REGENERATION,
      "fullRegeneration",
      stored.fullRegeneration,
    ),
    ...describeProviderKeys(context, stored, file),
    ...(runsCliProvider ? describeTimeoutKeys(context, stored.timeouts) : []),
    describeMoved(
      InstanceConfigKeys.DETAIL_CONCURRENCY,
      "detailConcurrency",
      stored.detailConcurrency,
    ),
    describeMoved(
      InstanceConfigKeys.HUGE_SPAN_RATIO,
      "hugeSpanRatio",
      stored.hugeSpanRatio,
    ),
    describeMoved(
      InstanceConfigKeys.REVISION_NARRATIVE,
      "revisionNarrative",
      stored.revisionNarrative,
    ),
    describeMoved(
      InstanceConfigKeys.FORCE_MULTI_CALL,
      "forceMultiCall",
      stored.forceMultiCall,
    ),
  ];
}

function describeChoiceKeys(
  context: KeyContext,
  stored: GeneratorSettings,
  file: GeneratorConfig,
  isUnreadable: boolean,
): readonly InstanceConfigKeyView[] {
  if (isUnreadable) {
    return [
      describeStoredKey(InstanceConfigKeys.PROVIDER),
      describeStoredKey(InstanceConfigKeys.MODEL),
    ];
  }
  const provider = toScalar(stored.provider);
  const model = toOptionalScalar(stored.model);
  return [
    isOtherProviderLine(context.fileKeys, file, stored)
      ? describeMovedKey(
          context,
          InstanceConfigKeys.PROVIDER,
          "generator.provider",
          provider,
        )
      : describeStoredKey(InstanceConfigKeys.PROVIDER, provider),
    isOtherModelLine(context.fileKeys, file, stored)
      ? describeMovedKey(
          context,
          InstanceConfigKeys.MODEL,
          "generator.model",
          model,
        )
      : describeStoredKey(InstanceConfigKeys.MODEL, model),
  ];
}

function describeProviderKeys(
  context: KeyContext,
  stored: GeneratorSettings,
  file: GeneratorConfig,
): readonly InstanceConfigKeyView[] {
  const block = file.provider === stored.provider ? file : undefined;
  switch (stored.provider) {
    case Providers.ANTHROPIC:
    case Providers.OPENAI:
      return [
        describeFileOnlyKey(
          context,
          InstanceConfigKeys.BASE_URL,
          "baseUrl",
          block,
          toOptional(readBaseUrl(block), toAddress),
        ),
      ];
    case Providers.OPENROUTER:
      return describeOpenRouterKeys(context, block);
    case Providers.CLAUDE_CODE:
    case Providers.CODEX:
    case Providers.CURSOR:
      return [
        describeFileOnlyKey(
          context,
          InstanceConfigKeys.COMMAND,
          "command",
          block,
          toScalar(readCommand(block) ?? DEFAULT_COMMANDS[stored.provider]),
        ),
      ];
  }
}

function readBaseUrl(block: ReadFileBlock): string | undefined {
  switch (block?.provider) {
    case Providers.ANTHROPIC:
    case Providers.OPENAI:
      return block.baseUrl;
    default:
      return undefined;
  }
}

function readCommand(block: ReadFileBlock): string | undefined {
  switch (block?.provider) {
    case Providers.CLAUDE_CODE:
    case Providers.CODEX:
    case Providers.CURSOR:
      return block.command;
    default:
      return undefined;
  }
}

function describeOpenRouterKeys(
  context: KeyContext,
  block: ReadFileBlock,
): readonly InstanceConfigKeyView[] {
  const routed = block?.provider === Providers.OPENROUTER ? block : undefined;
  return [
    describeFileOnlyKey(
      context,
      InstanceConfigKeys.PROVIDER_ROUTING,
      "providerRouting",
      block,
      toOptional(routed?.providerRouting, toOptionNames),
    ),
    describeFileOnlyKey(
      context,
      InstanceConfigKeys.REFERER,
      "referer",
      block,
      toOptional(routed?.referer, toAddress),
    ),
    describeFileOnlyKey(
      context,
      InstanceConfigKeys.TITLE,
      "title",
      block,
      toOptional(routed?.title, toScalar),
    ),
  ];
}

/** The harness timers: each its own setting, named as the file's `timeouts` line wrote it. */
function describeTimeoutKeys(
  context: KeyContext,
  timeouts: StoredTimeouts,
): readonly InstanceConfigKeyView[] {
  const describeTimeout = (
    key: InstanceConfigKey,
    field: keyof StoredTimeouts,
  ): InstanceConfigKeyView =>
    describeMovedKey(
      context,
      key,
      `${GENERATOR_PATH}.timeouts.${field}`,
      toOptional(timeouts[field], toScalar),
    );
  return [
    describeTimeout(InstanceConfigKeys.HARD_TIMEOUT, "hardMs"),
    describeTimeout(InstanceConfigKeys.INACTIVITY_TIMEOUT, "inactivityMs"),
    describeTimeout(InstanceConfigKeys.KILL_GRACE, "killGraceMs"),
  ];
}
