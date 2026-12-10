import { z } from "zod/v4";
import type { Result, ValueOf } from "types";
import { configError, type ConfigError } from "../contract/errors";
import { Efforts } from "../contract/generation";

// The `generator:` block of the Instance config: its schema, vocabulary and
// the defaults the config itself names. Adapter-free, so a process that
// reads the file without generating (the api) never loads an SDK.

/** Provider vocabulary. */
export const Providers = {
  ANTHROPIC: "anthropic",
  CLAUDE_CODE: "claude-code",
  CODEX: "codex",
  CURSOR: "cursor",
  OPENAI: "openai",
  OPENROUTER: "openrouter",
} as const;
export type Provider = ValueOf<typeof Providers>;

/** The providers that run a CLI on the worker's host; the shipped image installs none. */
export const HARNESS_PROVIDERS: ReadonlySet<Provider> = new Set([
  Providers.CLAUDE_CODE,
  Providers.CODEX,
  Providers.CURSOR,
]);

export const DEFAULT_ANTHROPIC_KEY_ENV = "ANTHROPIC_API_KEY";

/**
 * Normalized reasoning effort: the closed contract vocabulary
 * (`low | medium | high`), requested per generation. Optional on every
 * adapter; the DEFAULT (`medium`) lives at the consumption site in
 * brief-core, not here. Adapters that cannot honor it stay honest via
 * the origin stamp (`effort: null`), never a config rejection.
 */
export const effortSchema = z.enum(Efforts);
const effortOption = effortSchema.optional();

/**
 * Cross-revision regeneration policy: whether a new revision's brief anchors
 * to the previous one. `never` (the DEFAULT, applied at the worker's
 * consumption site like effort's) = always anchored; `on-model-swap` = fresh
 * restart only when the previous brief's stamped provider/model differs from
 * the current config; `always` = kill-switch, every generation fresh (also
 * the eval baseline-compat mode).
 */
export const FullRegenerations = {
  ALWAYS: "always",
  ON_MODEL_SWAP: "on-model-swap",
  NEVER: "never",
} as const;
export type FullRegeneration = ValueOf<typeof FullRegenerations>;

export const fullRegenerationSchema = z.enum(FullRegenerations);
const fullRegenerationOption = fullRegenerationSchema.optional();

/** Runs every brief through the multi-call path whatever the diff's size; off by default. */
export const forceMultiCallSchema = z.boolean();
const forceMultiCallOption = forceMultiCallSchema.optional();

/** `false` skips the revision narrative against the previous brief; on by default. */
export const revisionNarrativeSchema = z.boolean();
const revisionNarrativeOption = revisionNarrativeSchema.optional();

const HUGE_SPAN_RATIO_OUT_OF_RANGE = "must be a number above 0 and at most 1";

/**
 * The share of a pull request's changed lines at which an incremental span
 * falls back to the full brief; the DEFAULT is brief-core's
 * `DEFAULT_HUGE_SPAN_RATIO`.
 */
export const hugeSpanRatioSchema = z
  .number(HUGE_SPAN_RATIO_OUT_OF_RANGE)
  .gt(0, HUGE_SPAN_RATIO_OUT_OF_RANGE)
  .lte(1, HUGE_SPAN_RATIO_OUT_OF_RANGE);
const hugeSpanRatioOption = hugeSpanRatioSchema.optional();

/**
 * Detail calls a multi-call run keeps in flight at once; the DEFAULT (8) is
 * brief-core's `DEFAULT_DETAIL_CONCURRENCY`.
 */
export const detailConcurrencySchema = z.number().int().min(1);
const detailConcurrencyOption = detailConcurrencySchema.optional();

/** A model id as every provider's block takes it; a provider may narrow it. */
export const modelIdSchema = z.string().min(1);

const ANTHROPIC_BASE_URL_VERSION_ISSUE =
  "anthropic takes the gateway host root with no /v1 (the SDK appends /v1/messages)";

const VERSION_SEGMENT_SUFFIX = /\/v1\/?$/;

function endsWithVersionSegment(url: string): boolean {
  try {
    return VERSION_SEGMENT_SUFFIX.test(new URL(url).pathname);
  } catch {
    return false;
  }
}

export const anthropicOptions = z
  .object({
    provider: z.literal(Providers.ANTHROPIC),
    /**
     * Model id; default Opus 5.5. Sonnet (`claude-sonnet-5-5`) is the
     * cheaper option.
     */
    model: modelIdSchema.optional(),
    /** NAME of the env var holding the key (BYOK-by-env-name). */
    apiKeyEnv: z.string().min(1).optional(),
    /** Gateway host root without `/v1`; the canonical Anthropic host when absent. */
    baseUrl: z
      .string()
      .url()
      .refine((url) => !endsWithVersionSegment(url), {
        message: ANTHROPIC_BASE_URL_VERSION_ISSUE,
      })
      .optional(),
    effort: effortOption,
    fullRegeneration: fullRegenerationOption,
    forceMultiCall: forceMultiCallOption,
    revisionNarrative: revisionNarrativeOption,
    hugeSpanRatio: hugeSpanRatioOption,
    detailConcurrency: detailConcurrencyOption,
  })
  .strict();

/** One harness timer, in milliseconds. */
export const harnessTimeoutSchema = z.number().int().positive();

/** Harness timer tunables. */
const harnessTimeouts = z
  .object({
    hardMs: harnessTimeoutSchema.optional(),
    inactivityMs: harnessTimeoutSchema.optional(),
    killGraceMs: harnessTimeoutSchema.optional(),
  })
  .strict();

export const claudeCodeOptions = z
  .object({
    provider: z.literal(Providers.CLAUDE_CODE),
    /** Model id passed via --model; default Opus 5.5. */
    model: modelIdSchema.optional(),
    /** Binary path or name; default "claude" (PATH-resolved). */
    command: z.string().min(1).optional(),
    timeouts: harnessTimeouts.optional(),
    effort: effortOption,
    fullRegeneration: fullRegenerationOption,
    forceMultiCall: forceMultiCallOption,
    revisionNarrative: revisionNarrativeOption,
    hugeSpanRatio: hugeSpanRatioOption,
    detailConcurrency: detailConcurrencyOption,
  })
  .strict();

export const DEFAULT_CLAUDE_COMMAND = "claude";

export const codexOptions = z
  .object({
    provider: z.literal(Providers.CODEX),
    /** Model id for -m; absent → the CLI's configured default (the origin stamp
     * shows "codex-default"). */
    model: modelIdSchema.optional(),
    /** Binary path or name; default "codex" (PATH-resolved). */
    command: z.string().min(1).optional(),
    timeouts: harnessTimeouts.optional(),
    effort: effortOption,
    fullRegeneration: fullRegenerationOption,
    forceMultiCall: forceMultiCallOption,
    revisionNarrative: revisionNarrativeOption,
    hugeSpanRatio: hugeSpanRatioOption,
    detailConcurrency: detailConcurrencyOption,
  })
  .strict();

export const DEFAULT_CODEX_COMMAND = "codex";

export const cursorOptions = z
  .object({
    provider: z.literal(Providers.CURSOR),
    /** Model id VERBATIM from `cursor-agent --list-models`; effort rides
     * the id variant; bracketed ids refuse boot (the CLI rejects them). */
    model: modelIdSchema
      .refine((value) => !value.includes("["), {
        message:
          "bracket overrides are rejected by cursor-agent — pick an effort variant id from `cursor-agent --list-models` (e.g. gpt-5.2-high)",
      })
      .optional(),
    /** Binary path or name; default "cursor-agent" (PATH-resolved). */
    command: z.string().min(1).optional(),
    /**
     * Note: cursor's stream is pipe-silent until exit, so an unset
     * inactivityMs defaults to hardMs (wall-clock only), not the shared
     * 3-minute watchdog.
     */
    timeouts: harnessTimeouts.optional(),
    effort: effortOption,
    fullRegeneration: fullRegenerationOption,
    forceMultiCall: forceMultiCallOption,
    revisionNarrative: revisionNarrativeOption,
    hugeSpanRatio: hugeSpanRatioOption,
    detailConcurrency: detailConcurrencyOption,
  })
  .strict();

export const DEFAULT_CURSOR_COMMAND = "cursor-agent";

export const DEFAULT_OPENAI_KEY_ENV = "OPENAI_API_KEY";

export const openaiOptions = z
  .object({
    provider: z.literal(Providers.OPENAI),
    /** Model id; REQUIRED: there is no honest universal default here. */
    model: modelIdSchema,
    /** NAME of the env var holding the key (BYOK-by-env-name). */
    apiKeyEnv: z.string().min(1).optional(),
    /**
     * OpenAI-compatible server escape hatch. When set, the /models
     * preflight downgrades to warnings (self-hosted servers may not
     * implement it).
     */
    baseUrl: z.string().url().optional(),
    effort: effortOption,
    fullRegeneration: fullRegenerationOption,
    forceMultiCall: forceMultiCallOption,
    revisionNarrative: revisionNarrativeOption,
    hugeSpanRatio: hugeSpanRatioOption,
    detailConcurrency: detailConcurrencyOption,
  })
  .strict();

export const DEFAULT_OPENROUTER_KEY_ENV = "OPENROUTER_API_KEY";

export const openrouterOptions = z
  .object({
    provider: z.literal(Providers.OPENROUTER),
    /** Full OpenRouter slug (e.g. "anthropic/claude-opus-4.8"); REQUIRED. */
    model: modelIdSchema,
    apiKeyEnv: z.string().min(1).optional(),
    /**
     * OpenRouter provider-routing options (order, allow/deny, quantization…)
     * passed through under `provider`; `require_parameters: true` is forced
     * over whatever is set here.
     */
    providerRouting: z.record(z.string(), z.unknown()).optional(),
    /** Attribution headers. */
    referer: z.string().min(1).optional(),
    title: z.string().min(1).optional(),
    effort: effortOption,
    fullRegeneration: fullRegenerationOption,
    forceMultiCall: forceMultiCallOption,
    revisionNarrative: revisionNarrativeOption,
    hugeSpanRatio: hugeSpanRatioOption,
    detailConcurrency: detailConcurrencyOption,
  })
  .strict();

/**
 * The instance-config `generator:` block schema, one options schema per
 * provider. The YAML loader parses against this; `createGenerator`
 * re-validates so programmatic callers get the same errors.
 */
export const GeneratorConfigSchema = z.discriminatedUnion("provider", [
  anthropicOptions,
  claudeCodeOptions,
  codexOptions,
  cursorOptions,
  openaiOptions,
  openrouterOptions,
]);
export type GeneratorConfig = z.infer<typeof GeneratorConfigSchema>;

/** Zero-config default. */
export const defaultGeneratorConfig: GeneratorConfig = {
  provider: Providers.ANTHROPIC,
};

/** Provider tokens the schema knows. */
function registeredProviders(): string[] {
  return Object.values(Providers);
}

/**
 * Provider tokens are short kebab-case words (no digits; key material like
 * `sk-ant-api03-…` is kebab-shaped but digit-bearing and long); anything
 * outside this grammar is echoed redacted.
 */
const PROVIDER_TOKEN = /^[a-z][a-z-]{0,19}$/;

function describeConfigIssues(error: z.ZodError, config: unknown): string[] {
  // An unknown provider gets a purpose-built message naming the vocabulary;
  // the raw discriminated-union error is cryptic. The rejected value is
  // echoed ONLY when it looks like a token (a pasted credential must never
  // reach errors or logs).
  if (
    typeof config === "object" &&
    config !== null &&
    "provider" in config &&
    !registeredProviders().includes(String(Reflect.get(config, "provider")))
  ) {
    const rejected = String(Reflect.get(config, "provider"));
    const shown = PROVIDER_TOKEN.test(rejected)
      ? `"${rejected}"`
      : "(redacted)";
    return [
      `provider: unknown provider ${shown} (valid: ${registeredProviders().join(", ")})`,
    ];
  }
  return error.issues.map((issue) => {
    const path = issue.path.join(".") || "config";
    // Strict-object rejections list the offending KEY NAMES; render them
    // through the same token gate so a credential pasted as a key never
    // reaches errors or logs (typos like "modle" still echo).
    if (issue.code === "unrecognized_keys") {
      const shown = issue.keys
        .map((key) => (CONFIG_KEY_TOKEN.test(key) ? `"${key}"` : "(redacted)"))
        .join(", ");
      return `${path}: unrecognized key(s): ${shown}`;
    }
    return `${path}: ${issue.message}`;
  });
}

/** Config keys are short camelCase identifiers; echo anything else redacted. */
const CONFIG_KEY_TOKEN = /^[A-Za-z][A-Za-z-]{0,19}$/;

/**
 * Validate a config value against the provider union WITHOUT
 * constructing (the YAML loader's early gate; `createGenerator` re-runs the
 * same validation so programmatic callers get identical errors).
 */
export function validateGeneratorConfig(
  config: unknown,
): Result<GeneratorConfig, ConfigError> {
  const parsed = GeneratorConfigSchema.safeParse(config);
  if (!parsed.success) {
    return configError(describeConfigIssues(parsed.error, config));
  }
  return { ok: true, value: parsed.data };
}
