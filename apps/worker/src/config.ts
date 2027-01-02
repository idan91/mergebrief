import {
  loadGeneratorConfig,
  RUNTIME_MARKER_VAR,
  type ContextSourcesConfig,
  type GeneratorConfig,
  type TrackerConfig,
} from "generators";
import { loadInstanceConfig } from "generators/instance-config";
import type { LinkFetchPolicy } from "types/link-fetch";
import {
  isHttpUrl,
  loadConfig as loadPersistenceConfig,
  parseServerVersion,
  parseSettingsKeyRef,
  type FileSettingValues,
  type ResolveDsnOptions,
  type StoredRetention,
} from "persistence";
import type { TriggerConditionsBlock } from "generators/trigger-conditions";
import { Runtimes } from "types/runtime";
import type { Result, ValueOf } from "types/utils";

// ---------------------------------------------------------------------------
// Public config shape.
// ---------------------------------------------------------------------------

export interface WorkerConfig {
  /** Postgres connection URL; one DB is both store and queue. */
  readonly databaseUrl: string;
  /** Apply migrations at boot vs check-only refusal (MERGEBRIEF_AUTO_MIGRATE). */
  readonly autoMigrate: boolean;
  /** Connections the worker's pool opens at most (DATABASE_POOL_MAX). */
  readonly poolMax: number;
  /** Slots the runner drains jobs into (WORKER_CONCURRENCY). A slot is one
   * in-flight generation: an API stream, or a CLI child for CLI providers. */
  readonly concurrency: number;
  /** Slots of the large pool, which drains the multi-call runs (WORKER_LARGE_CONCURRENCY). */
  readonly largeConcurrency: number;
  /**
   * The file's two retention windows, null keeping rows forever. Read only
   * for the first-boot copy into Instance settings; each sweep reads the
   * settings when it starts.
   */
  readonly retention: StoredRetention;
  /**
   * The file's validated generator block, or the zero-config default. Its
   * moved keys are read only for the first-boot copy into Instance settings;
   * every run reads the settings, and takes from this block the keys no
   * setting holds, such as `command` and `baseUrl`.
   */
  readonly generator: GeneratorConfig;
  /** The web deployment's public origin; the Entry comment's deep-link base. */
  readonly publicBaseUrl: string;
  /**
   * The file's daily cap and draft wait, defaults included. Read only for
   * the first-boot copy into Instance settings; every run reads the settings.
   */
  readonly fileSettingValues: FileSettingValues;
  /** The Operators' GitHub ids: a repository one of them holds needs no `allowed.accounts` entry. */
  readonly operatorIds: ReadonlySet<bigint>;
  /** Every dotted path the file sets: boot names the ones no longer read once the Connections are prepared. */
  readonly fileKeys: ReadonlySet<string>;
  /** The credentialed context providers to construct; empty = built-ins only. */
  readonly contextSources: ContextSourcesConfig;
  /** The file's boards, read only for the first-boot copy into Instance settings (`seedInstanceSettings`). */
  readonly trackers: readonly TrackerConfig[];
  /** Whether issue references resolve beyond the PR's repo and its `issuesRepo`, while a GitHub tracker is stored; off by default. */
  readonly siblingRepos: boolean;
  /** The file's trigger conditions, read only for the first-boot copy into Instance settings (`seedInstanceSettings`). Absent: none. */
  readonly triggerConditions: TriggerConditionsBlock | undefined;
  /** The file's link fetching, read only for the first-boot copy into Instance settings (`seedInstanceSettings`); public when the block is absent. */
  readonly linkFetch: LinkFetchPolicy;
  /** `SERVER_VERSION`, recorded in `instance_version` at boot; `dev` when unset. */
  readonly serverVersion: string;
  /** `SETTINGS_KEY_REF`: the env var NAME Connections are sealed under. */
  readonly settingsKeyRef: string;
}

// ---------------------------------------------------------------------------
// Errors; expected failure (bad/missing env). Never throws.
// ---------------------------------------------------------------------------

export const ConfigErrorCodes = {
  INVALID: "invalid",
} as const;
export type ConfigErrorCode = ValueOf<typeof ConfigErrorCodes>;

export interface ConfigError {
  readonly code: ConfigErrorCode;
  readonly message: string;
  /**
   * Per-field problems as `field: reason`. Deliberately excludes the offending
   * VALUES; the connection string and the provider key are credentials.
   */
  readonly issues: readonly string[];
}

/** One slot where a CLI provider may run: each of its generations is a child process on the host. */
const DEFAULT_CONCURRENCY = 1;
/** The image runs API providers only, so a slot there waits on a response stream and costs little else. */
const IMAGE_DEFAULT_CONCURRENCY = 8;
/** Zero slots would drain nothing, so the knob's floor is one. */
const MIN_CONCURRENCY = 1;
/** One large slot: a multi-call run holds up to its detail concurrency in streams by itself. */
const DEFAULT_LARGE_CONCURRENCY = 1;

/** The worker's own knobs, parsed beside the loaders other packages own. */
interface WorkerKnobs {
  readonly concurrency: number;
  readonly largeConcurrency: number;
  readonly publicBaseUrl: string;
  readonly serverVersion: string;
  readonly settingsKeyRef: string;
}

function readDefaultConcurrency(
  env: Readonly<Record<string, string | undefined>>,
): number {
  return env[RUNTIME_MARKER_VAR] === Runtimes.COMPOSE_WORKER
    ? IMAGE_DEFAULT_CONCURRENCY
    : DEFAULT_CONCURRENCY;
}

/**
 * Read the slot count. Unset and empty both mean the default: compose passes an
 * unset variable through as an empty string.
 */
function parseConcurrency(
  raw: string | undefined,
  defaultSlots: number,
): Result<number, string> {
  if (raw === undefined || raw.trim() === "") {
    return { ok: true, value: defaultSlots };
  }

  const slots = Number(raw);
  if (!Number.isInteger(slots) || slots < MIN_CONCURRENCY) {
    return { ok: false, error: "must be a whole number of at least 1" };
  }

  return { ok: true, value: slots };
}

function parsePublicBaseUrl(raw: string | undefined): Result<string, string> {
  if (raw === undefined || raw === "") {
    return {
      ok: false,
      error: "required (the Entry comment's deep-link base)",
    };
  }
  const httpUrl = isHttpUrl(raw);
  if (!httpUrl) {
    return {
      ok: false,
      error: "must be an absolute http(s) URL without credentials",
    };
  }
  return { ok: true, value: raw };
}

function parseWorkerKnobs(
  env: Readonly<Record<string, string | undefined>>,
): Result<WorkerKnobs, readonly string[]> {
  const concurrency = parseConcurrency(
    env["WORKER_CONCURRENCY"],
    readDefaultConcurrency(env),
  );
  const largeConcurrency = parseConcurrency(
    env["WORKER_LARGE_CONCURRENCY"],
    DEFAULT_LARGE_CONCURRENCY,
  );
  const publicBaseUrl = parsePublicBaseUrl(env["PUBLIC_BASE_URL"]);
  const serverVersion = parseServerVersion(env["SERVER_VERSION"]);
  const settingsKeyRef = parseSettingsKeyRef(env["SETTINGS_KEY_REF"]);

  const allParsed =
    concurrency.ok &&
    largeConcurrency.ok &&
    publicBaseUrl.ok &&
    serverVersion.ok &&
    settingsKeyRef.ok;
  if (allParsed) {
    return {
      ok: true,
      value: {
        concurrency: concurrency.value,
        largeConcurrency: largeConcurrency.value,
        publicBaseUrl: publicBaseUrl.value,
        serverVersion: serverVersion.value,
        settingsKeyRef: settingsKeyRef.value,
      },
    };
  }

  const keyed = [
    ["WORKER_CONCURRENCY", concurrency],
    ["WORKER_LARGE_CONCURRENCY", largeConcurrency],
    ["PUBLIC_BASE_URL", publicBaseUrl],
    ["SERVER_VERSION", serverVersion],
    ["SETTINGS_KEY_REF", settingsKeyRef],
  ] as const;
  const issues = keyed.flatMap(([key, parsed]) =>
    parsed.ok ? [] : [`${key}: ${parsed.error}`],
  );
  return { ok: false, error: issues };
}

// ---------------------------------------------------------------------------
// Loader.
// ---------------------------------------------------------------------------

/**
 * Parse worker config from an injected env map, or a `ConfigError` listing the
 * invalid fields (values omitted; keys and connection strings are secrets).
 * No provider key is read here: a run takes it from the provider's Connection.
 */
export function loadConfig(
  env: NodeJS.ProcessEnv | Record<string, string | undefined>,
  // Forwarded to persistence's loader: the DATABASE_URL_FILE reader + the
  // shadow-warning sink live there; this loader adds nothing.
  persistenceOptions: ResolveDsnOptions = {},
): Result<WorkerConfig, ConfigError> {
  const issues: string[] = [];

  const persistence = loadPersistenceConfig(env, persistenceOptions);
  if (!persistence.ok) {
    issues.push(...persistence.error.issues);
  }

  // Loud migration gate: the removed variable must not be silently ignored;
  // a deployment that still sets it believes it controls the key source.
  if (env["GENERATOR_API_KEY_ENV"] !== undefined) {
    issues.push(
      "GENERATOR_API_KEY_ENV: removed, unset it: the provider's Connection holds its key",
    );
  }

  const generatorConfig = loadGeneratorConfig(env);
  if (!generatorConfig.ok) {
    issues.push(...generatorConfig.error.issues);
  }

  const knobs = parseWorkerKnobs(env);
  if (!knobs.ok) {
    issues.push(...knobs.error);
  }

  // The whole file again, for the draft wait and the keys it sets; the
  // generator loader above keeps neither.
  const instanceConfig = generatorConfig.ok
    ? loadInstanceConfig(generatorConfig.value.source)
    : undefined;
  if (instanceConfig !== undefined && !instanceConfig.ok) {
    issues.push(...instanceConfig.error.issues);
  }

  const refused =
    issues.length > 0 ||
    !persistence.ok ||
    !generatorConfig.ok ||
    !knobs.ok ||
    instanceConfig === undefined ||
    !instanceConfig.ok;
  if (refused) {
    return {
      ok: false,
      error: {
        code: ConfigErrorCodes.INVALID,
        message: "invalid worker configuration",
        issues,
      },
    };
  }

  return {
    ok: true,
    value: {
      databaseUrl: persistence.value.databaseUrl,
      autoMigrate: persistence.value.autoMigrate,
      poolMax: persistence.value.poolMax,
      concurrency: knobs.value.concurrency,
      largeConcurrency: knobs.value.largeConcurrency,
      retention: generatorConfig.value.retention,
      generator: generatorConfig.value.generator,
      publicBaseUrl: knobs.value.publicBaseUrl,
      fileSettingValues: {
        maxGenerationsPerDay: generatorConfig.value.spend.maxGenerationsPerDay,
        debounceSeconds:
          instanceConfig.value.policy.draftPolicy.debounceSeconds,
      },
      operatorIds: instanceConfig.value.policy.operatorIds,
      fileKeys: instanceConfig.value.fileKeys,
      contextSources: generatorConfig.value.contextSources,
      trackers: generatorConfig.value.trackers,
      siblingRepos: generatorConfig.value.siblingRepos,
      triggerConditions: generatorConfig.value.triggerConditions,
      linkFetch: generatorConfig.value.linkFetch,
      serverVersion: knobs.value.serverVersion,
      settingsKeyRef: knobs.value.settingsKeyRef,
    },
  };
}
