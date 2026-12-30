import type { z } from "zod/v4";
import { Providers, type Result } from "types";
import {
  ClaudeCodeGenerator,
  CLAUDE_CLI_ENV,
  CLAUDE_PROBE,
  CLAUDE_VERSION_POLICY,
  interpretClaudeAuthStatus,
} from "../adapters/claudeCode";
import {
  CodexGenerator,
  CODEX_CLI_ENV,
  CODEX_PROBE,
  CODEX_VERSION_POLICY,
  interpretCodexLoginStatus,
} from "../adapters/codex";
import {
  CursorGenerator,
  CURSOR_CLI_ENV,
  CURSOR_CWD_FILES,
  CURSOR_PROBE,
  CURSOR_VERSION_POLICY,
  interpretCursorAbout,
} from "../adapters/cursor";
import { createOpenAiCore } from "../adapters/openai";
import { CHECK_KEY_VARIABLE_ADVICE } from "../adapters/utils";
import { createOpenRouterCore } from "../adapters/openrouter";
import { GENERATION_OVERLOAD_WAITS } from "../adapters/provider-overload";
import { configError, type ConfigError } from "../contract/errors";
import {
  AnthropicGenerator,
  createAnthropicClient,
} from "../adapters/anthropic";
import type { Generator, Logger } from "../contract/generator";
import { probeHarnessCli } from "../harness/probe";
import { checkCliVersion } from "../harness/version-floor";
import { COMPOSE_WORKER_RUNTIME, ENV_VAR_NAME } from "./consts";
import {
  anthropicOptions,
  claudeCodeOptions,
  codexOptions,
  cursorOptions,
  DEFAULT_ANTHROPIC_KEY_ENV,
  DEFAULT_CLAUDE_COMMAND,
  DEFAULT_CODEX_COMMAND,
  DEFAULT_CURSOR_COMMAND,
  DEFAULT_OPENAI_KEY_ENV,
  DEFAULT_OPENROUTER_KEY_ENV,
  HARNESS_PROVIDERS,
  openaiOptions,
  openrouterOptions,
  validateGeneratorConfig,
  type GeneratorConfig,
} from "./generator-config";
import { RUNTIME_MARKER_VAR } from "./instancePolicy";

/** What a startup wiring injects; roots stay the only process.env readers. */
export interface CreateGeneratorDeps {
  env: Record<string, string | undefined>;
  /** Where failed-generation raw outputs are dumped (ephemeral). */
  failureDir: string;
  log?: Logger;
  /** A root that tags the plain-http warning takes it here; without one it goes to `log`. */
  onPlainHttp?: (warning: PlainHttpWarning) => void;
  /**
   * An API provider's key, from a root that holds it outside the env. Given
   * one, no variable is read for the key and the block's `apiKeyEnv` is
   * ignored. A harness provider takes none.
   */
  apiKey?: HandedApiKey;
}

export interface HandedApiKey {
  readonly value: string;
  /** What a refused key's message tells the operator to do. It names where the key lives, never the key. */
  readonly rejectedAdvice: string;
}

interface ResolvedApiKey {
  readonly value: string;
  readonly rejectedAdvice: string;
}

export interface PlainHttpWarning {
  message: string;
  host: string;
}

interface RegistryEntry<O extends z.ZodType> {
  options: O;
  create(
    options: z.infer<O>,
    deps: CreateGeneratorDeps,
  ): Promise<Result<Generator, ConfigError>>;
}

/** Generic entry helper: ties each schema to its create without widening. */
function defineEntry<O extends z.ZodType>(
  entry: RegistryEntry<O>,
): RegistryEntry<O> {
  return entry;
}

const LOOPBACK_HOSTS: readonly string[] = ["localhost", "127.0.0.1", "[::1]"];

/** A warning, never a refusal: a gateway on a private network is a fair setup. */
function warnOnPlainHttp(
  baseUrl: string | undefined,
  deps: CreateGeneratorDeps,
): void {
  if (baseUrl === undefined) {
    return;
  }
  const url = new URL(baseUrl);
  const leavesTheHost =
    url.protocol === "http:" && !LOOPBACK_HOSTS.includes(url.hostname);
  if (!leavesTheHost) {
    return;
  }

  const warning: PlainHttpWarning = {
    message: `generator.baseUrl uses plain http to ${url.hostname}: the API key and the pull request's code travel unencrypted`,
    host: url.hostname,
  };
  if (deps.onPlainHttp !== undefined) {
    deps.onPlainHttp(warning);
    return;
  }
  deps.log?.(warning.message);
}

/** The handed key when the root gave one; otherwise `apiKeyEnv` (or the adapter default) read from the injected env by NAME. */
function resolveApiKey(
  deps: CreateGeneratorDeps,
  keyEnv: string,
): Result<ResolvedApiKey, ConfigError> {
  if (deps.apiKey !== undefined) {
    if (deps.apiKey.value.length === 0) {
      return configError(["the provider API key handed in is empty"]);
    }
    return { ok: true, value: deps.apiKey };
  }

  if (!ENV_VAR_NAME.test(keyEnv)) {
    return configError([
      "apiKeyEnv: must be an environment variable NAME (UPPERCASE letters, digits, underscores) — never a key value",
    ]);
  }
  const key = deps.env[keyEnv];
  if (typeof key !== "string" || key.length === 0) {
    return configError([`${keyEnv}: provider API key env var is not set`]);
  }
  return {
    ok: true,
    value: { value: key, rejectedAdvice: CHECK_KEY_VARIABLE_ADVICE },
  };
}

export const GENERATOR_REGISTRY = {
  [Providers.ANTHROPIC]: defineEntry({
    options: anthropicOptions,
    create: async (options, deps) => {
      const key = resolveApiKey(
        deps,
        options.apiKeyEnv ?? DEFAULT_ANTHROPIC_KEY_ENV,
      );
      if (!key.ok) {
        return key;
      }
      warnOnPlainHttp(options.baseUrl, deps);
      return {
        ok: true,
        value: new AnthropicGenerator(
          createAnthropicClient({
            apiKey: key.value.value,
            baseUrl: options.baseUrl,
          }),
          deps.failureDir,
          options.model,
          GENERATION_OVERLOAD_WAITS,
        ),
      };
    },
  }),
  [Providers.CLAUDE_CODE]: defineEntry({
    options: claudeCodeOptions,
    create: async (options, deps) => {
      const command = options.command ?? DEFAULT_CLAUDE_COMMAND;
      // Boot probe: a misconfigured instance refuses boot instead of failing
      // inside jobs. The interpreters add the billing checks: version-floor
      // warning + subscription-route assertion (API-key route = ConfigError).
      const probeArgs: Parameters<typeof probeHarnessCli>[0] = {
        command,
        versionArgv: [...CLAUDE_PROBE.versionArgv],
        authArgv: [...CLAUDE_PROBE.authArgv],
        authFailureHint: CLAUDE_PROBE.authFailureHint,
        env: deps.env,
        cliEnv: CLAUDE_CLI_ENV,
        interpretVersionOutput: (stdout) =>
          checkCliVersion(stdout, CLAUDE_VERSION_POLICY),
        interpretAuthOutput: interpretClaudeAuthStatus,
      };
      if (deps.log) {
        probeArgs.log = deps.log;
      }
      const probe = await probeHarnessCli(probeArgs);
      if (!probe.ok) {
        return probe;
      }
      return {
        ok: true,
        value: new ClaudeCodeGenerator({
          command,
          model: options.model,
          failureDir: deps.failureDir,
          timeouts: options.timeouts,
          env: deps.env,
          onModelMismatch: (requested, served) =>
            deps.log?.(
              `claude-code served-model mismatch: requested ${requested}, served ${served.join(", ")}`,
            ),
        }),
      };
    },
  }),
  [Providers.CODEX]: defineEntry({
    options: codexOptions,
    create: async (options, deps) => {
      const command = options.command ?? DEFAULT_CODEX_COMMAND;
      const probeArgs: Parameters<typeof probeHarnessCli>[0] = {
        command,
        versionArgv: [...CODEX_PROBE.versionArgv],
        authArgv: [...CODEX_PROBE.authArgv],
        authFailureHint: CODEX_PROBE.authFailureHint,
        env: deps.env,
        cliEnv: CODEX_CLI_ENV,
        interpretVersionOutput: (stdout) =>
          checkCliVersion(stdout, CODEX_VERSION_POLICY),
        interpretAuthOutput: interpretCodexLoginStatus,
      };
      if (deps.log) {
        probeArgs.log = deps.log;
      }
      const probe = await probeHarnessCli(probeArgs);
      if (!probe.ok) {
        return probe;
      }
      return {
        ok: true,
        value: new CodexGenerator({
          command,
          model: options.model,
          failureDir: deps.failureDir,
          timeouts: options.timeouts,
          env: deps.env,
        }),
      };
    },
  }),
  [Providers.CURSOR]: defineEntry({
    options: cursorOptions,
    create: async (options, deps) => {
      const command = options.command ?? DEFAULT_CURSOR_COMMAND;
      // The interpreters carry the whole auth verdict: `about` exits 0 even
      // logged out, so the generic nonzero-exit check alone would pass an
      // unauthenticated CLI into jobs.
      const probeArgs: Parameters<typeof probeHarnessCli>[0] = {
        command,
        versionArgv: [...CURSOR_PROBE.versionArgv],
        authArgv: [...CURSOR_PROBE.authArgv],
        authFailureHint: CURSOR_PROBE.authFailureHint,
        env: deps.env,
        cliEnv: CURSOR_CLI_ENV,
        cwdFiles: CURSOR_CWD_FILES,
        interpretVersionOutput: (stdout) =>
          checkCliVersion(stdout, CURSOR_VERSION_POLICY),
        interpretAuthOutput: interpretCursorAbout,
      };
      if (deps.log) {
        probeArgs.log = deps.log;
      }
      const probe = await probeHarnessCli(probeArgs);
      if (!probe.ok) {
        return probe;
      }
      return {
        ok: true,
        value: new CursorGenerator({
          command,
          model: options.model,
          failureDir: deps.failureDir,
          timeouts: options.timeouts,
          env: deps.env,
        }),
      };
    },
  }),
  [Providers.OPENAI]: defineEntry({
    options: openaiOptions,
    create: async (options, deps) => {
      const key = resolveApiKey(
        deps,
        options.apiKeyEnv ?? DEFAULT_OPENAI_KEY_ENV,
      );
      if (!key.ok) {
        return key;
      }
      warnOnPlainHttp(options.baseUrl, deps);
      return createOpenAiCore({
        apiKey: key.value.value,
        rejectedKeyAdvice: key.value.rejectedAdvice,
        model: options.model,
        failureDir: deps.failureDir,
        baseUrl: options.baseUrl,
        provider: Providers.OPENAI,
        log: deps.log,
        overloadWaits: GENERATION_OVERLOAD_WAITS,
      });
    },
  }),
  [Providers.OPENROUTER]: defineEntry({
    options: openrouterOptions,
    create: async (options, deps) => {
      const key = resolveApiKey(
        deps,
        options.apiKeyEnv ?? DEFAULT_OPENROUTER_KEY_ENV,
      );
      if (!key.ok) {
        return key;
      }
      return createOpenRouterCore({
        apiKey: key.value.value,
        rejectedKeyAdvice: key.value.rejectedAdvice,
        model: options.model,
        failureDir: deps.failureDir,
        providerRouting: options.providerRouting,
        referer: options.referer,
        title: options.title,
        // No hook here: createOpenRouterCore already logs mismatches via
        // deps.log; the hook is for UI surfacing.
        log: deps.log,
        overloadWaits: GENERATION_OVERLOAD_WAITS,
      });
    },
  }),
} as const;

// Compile-time sync guards: adding a registry entry without listing its
// options schema in `GeneratorConfigSchema` (or its case in the dispatch below)
// breaks the build instead of leaving the provider unconstructible.
type RegistryProviders = keyof typeof GENERATOR_REGISTRY;
type UnionProviders = GeneratorConfig["provider"];
type AssertUnionCoversRegistry = [RegistryProviders] extends [UnionProviders]
  ? true
  : never;
type AssertRegistryCoversUnion = [UnionProviders] extends [RegistryProviders]
  ? true
  : never;
const unionCoversRegistry: AssertUnionCoversRegistry = true;
const registryCoversUnion: AssertRegistryCoversUnion = true;
void unionCoversRegistry;
void registryCoversUnion;

/**
 * Validate a generator config and construct its adapter. Async because
 * harness entries run boot probes (`<cli> --version` + auth preflight) at
 * construction. Never throws for expected misconfiguration.
 */
export async function createGenerator(
  config: unknown,
  deps: CreateGeneratorDeps,
): Promise<Result<Generator, ConfigError>> {
  const parsed = validateGeneratorConfig(config);
  if (!parsed.ok) {
    return parsed;
  }
  // Harness CLIs are never installed in the compose worker image. Refuse with
  // the operator's actual options BEFORE the probe hunts for a binary that
  // cannot exist there.
  if (
    HARNESS_PROVIDERS.has(parsed.value.provider) &&
    deps.env[RUNTIME_MARKER_VAR] === COMPOSE_WORKER_RUNTIME
  ) {
    return configError([
      `provider: harness CLIs (${[...HARNESS_PROVIDERS].join(", ")}) are not available in the compose worker — use an API provider, or point the worker at its own MERGEBRIEF_CONFIG (see docs/self-host/generators.md)`,
    ]);
  }
  // Dispatch by discriminant; the switch keeps option-to-create type
  // correlation without casts; exhaustiveness is compiler-checked.
  switch (parsed.value.provider) {
    case Providers.ANTHROPIC:
      return GENERATOR_REGISTRY[Providers.ANTHROPIC].create(parsed.value, deps);
    case Providers.CLAUDE_CODE:
      return GENERATOR_REGISTRY[Providers.CLAUDE_CODE].create(
        parsed.value,
        deps,
      );
    case Providers.CODEX:
      return GENERATOR_REGISTRY[Providers.CODEX].create(parsed.value, deps);
    case Providers.CURSOR:
      return GENERATOR_REGISTRY[Providers.CURSOR].create(parsed.value, deps);
    case Providers.OPENAI:
      return GENERATOR_REGISTRY[Providers.OPENAI].create(parsed.value, deps);
    case Providers.OPENROUTER:
      return GENERATOR_REGISTRY[Providers.OPENROUTER].create(
        parsed.value,
        deps,
      );
  }
}
