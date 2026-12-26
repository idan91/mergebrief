// The generator keys that moved out of the config file into Instance
// settings: their stored shapes, the first-boot copy of a file's block, and
// the block a reading's generator is built from. Adapter-free, so the api
// reads them without loading an SDK.
import {
  ProviderConnectionTypes,
  InstanceConfigKeys,
  Providers,
  type ProviderConnectionType,
  type Effort,
  type FullRegeneration,
  type Provider,
  type Result,
  type RunModel,
} from "types";
import { z } from "zod/v4";
import {
  ConfigErrorReasons,
  configError,
  type ConfigError,
} from "../contract/errors";
import {
  COMPOSE_WORKER_RUNTIME,
  DEFAULT_ANTHROPIC_BASE_URL,
  DEFAULT_OPENAI_BASE_URL,
  ENV_VAR_NAME,
  OPENROUTER_BASE_URL,
} from "./consts";
import {
  DEFAULT_ANTHROPIC_KEY_ENV,
  DEFAULT_OPENAI_KEY_ENV,
  DEFAULT_OPENROUTER_KEY_ENV,
  defaultGeneratorConfig,
  detailConcurrencySchema,
  effortSchema,
  forceMultiCallSchema,
  fullRegenerationSchema,
  GeneratorConfigSchema,
  HARNESS_PROVIDERS,
  harnessTimeoutSchema,
  hugeSpanRatioSchema,
  modelIdSchema,
  revisionNarrativeSchema,
  validateGeneratorConfig,
  type GeneratorConfig,
} from "./generator-config";

/** The one row that holds the provider with its model and effort. */
export const GENERATOR_SETTING_KEY = "generator";

/**
 * The block keys no Instance setting holds. The built block takes them from
 * the file, and only while the file names the stored provider. `apiKeyEnv`
 * is not one: an API provider's key is its Connection's.
 */
export const FILE_ONLY_GENERATOR_KEYS: readonly string[] = [
  "baseUrl",
  "command",
  "providerRouting",
  "referer",
  "title",
];

const storedGeneratorSchema = z.strictObject({
  provider: z.enum(Providers),
  model: modelIdSchema.optional(),
  effort: effortSchema.optional(),
});

/** The harness timers as stored: one row each, so each is set or not on its own. */
export interface StoredTimeouts {
  readonly hardMs: number | undefined;
  readonly inactivityMs: number | undefined;
  readonly killGraceMs: number | undefined;
}

/** The stored generator values of one reading. `undefined` is not set: the consumer's default applies. */
export interface GeneratorSettings {
  readonly provider: Provider;
  readonly model: string | undefined;
  readonly effort: Effort | undefined;
  readonly fullRegeneration: FullRegeneration | undefined;
  readonly forceMultiCall: boolean | undefined;
  readonly revisionNarrative: boolean | undefined;
  readonly detailConcurrency: number | undefined;
  readonly hugeSpanRatio: number | undefined;
  readonly timeouts: StoredTimeouts;
}

export interface GeneratorSettingsReading {
  readonly values: GeneratorSettings;
  /** Keys whose stored value did not parse and read as not set instead. */
  readonly unreadableKeys: readonly string[];
}

/** What one stored row holds: a JSON value with no absent field in it. */
export type GeneratorSeedValue =
  | string
  | number
  | boolean
  | null
  | Readonly<Record<string, string>>;

/** One key with the value the first boot copies for it. */
export type GeneratorSeed = readonly [key: string, value: GeneratorSeedValue];

interface RowReader {
  readonly settings: ReadonlyMap<string, unknown>;
  /** Filled as rows are read. */
  readonly unreadableKeys: string[];
}

function readRow<Value>(
  reader: RowReader,
  key: string,
  schema: z.ZodType<Value>,
): Value | undefined {
  if (!reader.settings.has(key)) {
    return undefined;
  }
  const parsed = schema.safeParse(reader.settings.get(key));
  if (!parsed.success) {
    reader.unreadableKeys.push(key);
    return undefined;
  }
  return parsed.data;
}

/** A knob's row: null is stored for not set. */
function readKnob<Value>(
  reader: RowReader,
  key: string,
  schema: z.ZodType<Value>,
): Value | undefined {
  return readRow(reader, key, schema.nullable()) ?? undefined;
}

/**
 * Reads every generator value from a settings reading. A missing generator
 * row reads as the zero-config provider; one that does not parse reads the
 * same but is named by its key, and a run refuses it
 * (`refuseUnreadableGeneratorRow`). Any other row that does not parse reads
 * as not set.
 */
export function readGeneratorSettings(
  settings: ReadonlyMap<string, unknown>,
): GeneratorSettingsReading {
  const reader: RowReader = { settings, unreadableKeys: [] };
  const generator = readRow(
    reader,
    GENERATOR_SETTING_KEY,
    storedGeneratorSchema,
  );
  const values: GeneratorSettings = {
    provider: generator?.provider ?? defaultGeneratorConfig.provider,
    model: generator?.model,
    effort: generator?.effort,
    fullRegeneration: readKnob(
      reader,
      InstanceConfigKeys.FULL_REGENERATION,
      fullRegenerationSchema,
    ),
    forceMultiCall: readKnob(
      reader,
      InstanceConfigKeys.FORCE_MULTI_CALL,
      forceMultiCallSchema,
    ),
    revisionNarrative: readKnob(
      reader,
      InstanceConfigKeys.REVISION_NARRATIVE,
      revisionNarrativeSchema,
    ),
    detailConcurrency: readKnob(
      reader,
      InstanceConfigKeys.DETAIL_CONCURRENCY,
      detailConcurrencySchema,
    ),
    hugeSpanRatio: readKnob(
      reader,
      InstanceConfigKeys.HUGE_SPAN_RATIO,
      hugeSpanRatioSchema,
    ),
    timeouts: {
      hardMs: readKnob(
        reader,
        InstanceConfigKeys.HARD_TIMEOUT,
        harnessTimeoutSchema,
      ),
      inactivityMs: readKnob(
        reader,
        InstanceConfigKeys.INACTIVITY_TIMEOUT,
        harnessTimeoutSchema,
      ),
      killGraceMs: readKnob(
        reader,
        InstanceConfigKeys.KILL_GRACE,
        harnessTimeoutSchema,
      ),
    },
  };
  return { values, unreadableKeys: reader.unreadableKeys };
}

/** Whether the stored provider, model and effort row is there but does not parse. */
export function isGeneratorRowUnreadable(
  reading: GeneratorSettingsReading,
): boolean {
  return reading.unreadableKeys.includes(GENERATOR_SETTING_KEY);
}

/**
 * Refuses a reading whose generator row does not parse: no provider is
 * chosen, and the zero-config one never runs in its place. Deterministic, so
 * each claim fails until an Operator saves the choice again; the reason lets
 * a boot go on without a generator, as for any other unreadable setting.
 */
export function refuseUnreadableGeneratorRow(
  reading: GeneratorSettingsReading,
): Result<undefined, ConfigError> {
  if (!isGeneratorRowUnreadable(reading)) {
    return { ok: true, value: undefined };
  }
  return configError(
    [
      `${GENERATOR_SETTING_KEY}: the stored provider, model and effort do not parse, so no run starts; choose the provider again in Instance settings`,
    ],
    { reason: ConfigErrorReasons.GENERATOR_ROW_UNREADABLE },
  );
}

/**
 * The stored generator keys that do not parse and read as their built-in
 * default, as the first-boot copy names them. The generator row is not one:
 * a run refuses it, and its reader names it.
 */
export function listUnreadableGeneratorKeys(
  settings: ReadonlyMap<string, unknown>,
): readonly string[] {
  const { unreadableKeys } = readGeneratorSettings(settings);
  return unreadableKeys.filter((key) => key !== GENERATOR_SETTING_KEY);
}

function shapeGeneratorRow(file: GeneratorConfig): Record<string, string> {
  const row: Record<string, string> = { provider: file.provider };
  if (file.model !== undefined) {
    row["model"] = file.model;
  }
  if (file.effort !== undefined) {
    row["effort"] = file.effort;
  }
  return row;
}

/**
 * What the first boot copies for a file's block: every key, a knob the block
 * leaves out as null, so a key is read from the file exactly once. The
 * timers come from the block's `timeouts` when its provider takes them.
 */
export function listGeneratorSeeds(
  file: GeneratorConfig,
): readonly GeneratorSeed[] {
  const timeouts = "timeouts" in file ? file.timeouts : undefined;
  return [
    [GENERATOR_SETTING_KEY, shapeGeneratorRow(file)],
    [InstanceConfigKeys.FULL_REGENERATION, file.fullRegeneration ?? null],
    [InstanceConfigKeys.FORCE_MULTI_CALL, file.forceMultiCall ?? null],
    [InstanceConfigKeys.REVISION_NARRATIVE, file.revisionNarrative ?? null],
    [InstanceConfigKeys.DETAIL_CONCURRENCY, file.detailConcurrency ?? null],
    [InstanceConfigKeys.HUGE_SPAN_RATIO, file.hugeSpanRatio ?? null],
    [InstanceConfigKeys.HARD_TIMEOUT, timeouts?.hardMs ?? null],
    [InstanceConfigKeys.INACTIVITY_TIMEOUT, timeouts?.inactivityMs ?? null],
    [InstanceConfigKeys.KILL_GRACE, timeouts?.killGraceMs ?? null],
  ];
}

/** Whether a provider's block takes `timeouts`: the harness providers. */
function takesTimeouts(provider: string): boolean {
  const options = GeneratorConfigSchema.options.find(
    (candidate) => candidate.shape.provider.value === provider,
  );
  return options !== undefined && "timeouts" in options.shape;
}

function pickSetTimeouts(timeouts: StoredTimeouts): Record<string, number> {
  const set: Record<string, number> = {};
  for (const [name, value] of Object.entries(timeouts)) {
    if (value !== undefined) {
      set[name] = value;
    }
  }
  return set;
}

function pickFileOnlyKeys(file: GeneratorConfig): Record<string, unknown> {
  const kept = Object.entries(file).filter(([key]) =>
    FILE_ONLY_GENERATOR_KEYS.includes(key),
  );
  return Object.fromEntries(kept);
}

/**
 * The block a reading's generator is built from: the stored provider and
 * model, or the `pin`'s in their place, the stored timers for a provider that
 * takes them, and the file's file-only keys while the file names the same
 * provider. A pin with no model builds on the adapter's default whatever model
 * is stored, and a pinned provider this release does not know is refused. The effort and the worker's knobs stay out: no adapter reads them
 * when it is built. Refused when the provider's own schema refuses the block,
 * such as a stored provider that needs a model with none stored.
 */
export function composeGeneratorConfig(
  file: GeneratorConfig,
  stored: GeneratorSettings,
  pin?: RunModel,
): Result<GeneratorConfig, ConfigError> {
  const provider = pin?.provider ?? stored.provider;
  const model = pin === undefined ? stored.model : pin.model;
  const block: Record<string, unknown> = { provider };
  if (model !== undefined) {
    block["model"] = model;
  }

  const timeouts = pickSetTimeouts(stored.timeouts);
  if (takesTimeouts(provider) && Object.keys(timeouts).length > 0) {
    block["timeouts"] = timeouts;
  }
  if (file.provider === provider) {
    Object.assign(block, pickFileOnlyKeys(file));
  }

  return validateGeneratorConfig(block);
}

/**
 * The providers this instance can generate with, as a picker lists them:
 * the API providers, then the CLI providers unless `runtime` marks the
 * shipped image, which installs no CLI.
 */
export function listRunnableProviders(
  runtime: string | undefined,
): readonly Provider[] {
  const providers = Object.values(Providers);
  const apiProviders = providers.filter(
    (provider) => !HARNESS_PROVIDERS.has(provider),
  );
  if (runtime === COMPOSE_WORKER_RUNTIME) {
    return apiProviders;
  }
  return [...apiProviders, ...HARNESS_PROVIDERS];
}

const PROVIDER_CONNECTION_TYPES: readonly string[] = Object.values(
  ProviderConnectionTypes,
);

/** Whether a Connection type holds a model provider's key, not a tracker's credential. */
export function isProviderConnectionType(
  type: string,
): type is ProviderConnectionType {
  return PROVIDER_CONNECTION_TYPES.includes(type);
}

/** The Connection that holds a provider's key; none for a harness provider, which signs in through its CLI. */
export function findConnectionType(
  provider: Provider,
): ProviderConnectionType | undefined {
  return isProviderConnectionType(provider) ? provider : undefined;
}

const PROVIDER_BASE_URLS: Readonly<Record<ProviderConnectionType, string>> = {
  [ProviderConnectionTypes.ANTHROPIC]: DEFAULT_ANTHROPIC_BASE_URL,
  [ProviderConnectionTypes.OPENAI]: DEFAULT_OPENAI_BASE_URL,
  [ProviderConnectionTypes.OPENROUTER]: OPENROUTER_BASE_URL,
};

/**
 * The host root a provider's key is sent to, as its adapter takes it: the
 * file block's `baseUrl` while the file names that provider and sets one,
 * else the provider's own.
 */
export function resolveConnectionBaseUrl(
  type: ProviderConnectionType,
  file: GeneratorConfig,
): string {
  const fileBaseUrl =
    file.provider === type && "baseUrl" in file ? file.baseUrl : undefined;
  return fileBaseUrl ?? PROVIDER_BASE_URLS[type];
}

/**
 * The host a provider's key is sent to, which its Connection is sealed for:
 * the origin of `resolveConnectionBaseUrl`. Scheme, host name in lower case
 * and port, so `http://` on a host never opens a key saved for `https://` on
 * it.
 */
export function resolveConnectionHost(
  type: ProviderConnectionType,
  file: GeneratorConfig,
): string {
  return new URL(resolveConnectionBaseUrl(type, file)).origin;
}

const DEFAULT_KEY_VARIABLES: Readonly<Record<ProviderConnectionType, string>> =
  {
    [ProviderConnectionTypes.ANTHROPIC]: DEFAULT_ANTHROPIC_KEY_ENV,
    [ProviderConnectionTypes.OPENAI]: DEFAULT_OPENAI_KEY_ENV,
    [ProviderConnectionTypes.OPENROUTER]: DEFAULT_OPENROUTER_KEY_ENV,
  };

/**
 * The variable a provider's key was read from before a Connection held it:
 * the file's `apiKeyEnv` while the file names that provider and it is the
 * one in effect, else the provider's default. `apiKeyEnv` is any non-empty
 * text to the schema, so a pasted key would pass it: a name not shaped like
 * a variable is withheld.
 */
export function nameProviderKeyVariable(
  type: ProviderConnectionType,
  file: GeneratorConfig,
  providerInEffect: Provider,
): string | undefined {
  const readsFile = type === providerInEffect && file.provider === type;
  const fileName =
    readsFile && "apiKeyEnv" in file ? file.apiKeyEnv : undefined;
  const name = fileName ?? DEFAULT_KEY_VARIABLES[type];
  return ENV_VAR_NAME.test(name) ? name : undefined;
}

/**
 * Every variable `nameProviderKeyVariable` can name for this file: each
 * provider's default and the file's `apiKeyEnv`, the ones shaped like a name.
 */
export function listProviderKeyVariables(file: GeneratorConfig): string[] {
  const fileName = "apiKeyEnv" in file ? file.apiKeyEnv : undefined;
  const names = [...Object.values(DEFAULT_KEY_VARIABLES), fileName];
  return names.filter(
    (name): name is string => name !== undefined && ENV_VAR_NAME.test(name),
  );
}

/** Only the trusted instance file can constrain OpenRouter upstreams. */
export function readProviderRouting(file: GeneratorConfig | undefined) {
  return file?.provider === Providers.OPENROUTER
    ? file.providerRouting
    : undefined;
}
