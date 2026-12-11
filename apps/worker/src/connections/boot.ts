// What boot does to Connections once the schema is current, before the first
// settings reading: require the settings key when a secret must be sealed or
// opened, re-seal rows under an older key ref, and seal the provider key,
// the tracker tokens and the URL fallback token the environment held before
// Connections, once per type.
import {
  ContextSourceTypes,
  DEFAULT_JIRA_EMAIL_ENV,
  DEFAULT_JIRA_TOKEN_ENV,
  DEFAULT_NOTION_TOKEN_ENV,
  type ContextSourcesConfig,
} from "generators";
import {
  findConnectionType,
  nameProviderKeyVariable,
  readGeneratorSettings,
  resolveConnectionHost,
} from "generators/generator-settings";
import {
  buildJiraSiteOrigin,
  NOTION_API_ORIGIN,
} from "generators/tracker-connections";
import { FALLBACK_TOKEN_KEY, GITHUB_API_ORIGIN } from "github";
import {
  ENV_KEYS_READ_SETTING_KEY,
  formatJiraCredential,
  SettingChangeKinds,
  SettingSaveFailures,
  type InstanceSettingsReading,
} from "persistence";
import {
  ConnectionStates,
  ConnectionTypes,
  ProviderConnectionTypes,
  TrackerConnectionTypes,
  type ConnectionType,
} from "types/connections";
import type { Provider } from "types/generator-config";
import type { Result } from "types/utils";
import { UNOPENABLE_ERRORS } from "./consts";
import { openSealedRow } from "./open";
import {
  UnopenableReasons,
  type ConnectionBootOptions,
  type ConnectionBootRefusal,
} from "./types";

/** A save that loses to another process's save of the list reads again; three workers booting at once settle in this many. */
const MARK_ATTEMPTS = 3;

const EVERY_PROVIDER_TYPE = Object.values(ProviderConnectionTypes);

/** A secret the environment may still hold for a type this boot reads. */
interface EnvKey {
  readonly type: ConnectionType;
  /** The origin it is sealed for. */
  readonly host: string;
  /** Each variable it is read from, in the order a leftover line names them. */
  readonly variables: readonly string[];
  /** The provider's `apiKeyEnv` is not shaped like a variable name, so nothing was read. */
  readonly isUnnamed: boolean;
  /** Absent when any of its variables is unset or empty. */
  readonly secret: string | undefined;
}

function listReadTypes(reading: InstanceSettingsReading): ReadonlySet<string> {
  const entries = reading.entries.get(ENV_KEYS_READ_SETTING_KEY) ?? [];
  return new Set(entries.map((entry) => entry.entryKey));
}

function readEnvValue(
  env: ConnectionBootOptions["env"],
  variable: string | undefined,
): string | undefined {
  const value = variable === undefined ? undefined : env[variable];
  return value === undefined || value === "" ? undefined : value;
}

/**
 * The key this boot reads from the environment: the provider in effect's,
 * and only while its type was never read before.
 */
function findEnvKey(
  options: ConnectionBootOptions,
  provider: Provider,
  readTypes: ReadonlySet<string>,
): EnvKey | undefined {
  const type = findConnectionType(provider);
  if (type === undefined || readTypes.has(type)) {
    return undefined;
  }
  const variable = nameProviderKeyVariable(
    type,
    options.fileGenerator,
    provider,
  );
  return {
    type,
    host: resolveConnectionHost(type, options.fileGenerator),
    variables: variable === undefined ? [] : [variable],
    isUnnamed: variable === undefined,
    secret: readEnvValue(options.env, variable),
  };
}

/** The Jira account the variables hold: none unless both are set. */
function readJiraEnvSecret(
  env: ConnectionBootOptions["env"],
  emailVariable: string,
  tokenVariable: string,
): string | undefined {
  const email = readEnvValue(env, emailVariable);
  const token = readEnvValue(env, tokenVariable);
  if (email === undefined || token === undefined) {
    return undefined;
  }
  return formatJiraCredential({ email, token });
}

/** The secret each `contextSources` entry names, read or not. */
function listTrackerEnvKeys(
  env: ConnectionBootOptions["env"],
  contextSources: ContextSourcesConfig,
): EnvKey[] {
  return contextSources.flatMap((entry): EnvKey[] => {
    if (entry.type === ContextSourceTypes.NOTION) {
      const variable = entry.tokenEnv ?? DEFAULT_NOTION_TOKEN_ENV;
      return [
        {
          type: TrackerConnectionTypes.NOTION,
          host: NOTION_API_ORIGIN,
          variables: [variable],
          isUnnamed: false,
          secret: readEnvValue(env, variable),
        },
      ];
    }
    const host = buildJiraSiteOrigin(entry.site);
    if (host === undefined) {
      return [];
    }
    const emailVariable = entry.emailEnv ?? DEFAULT_JIRA_EMAIL_ENV;
    const tokenVariable = entry.tokenEnv ?? DEFAULT_JIRA_TOKEN_ENV;
    return [
      {
        type: TrackerConnectionTypes.JIRA,
        host,
        variables: [emailVariable, tokenVariable],
        isUnnamed: false,
        secret: readJiraEnvSecret(env, emailVariable, tokenVariable),
      },
    ];
  });
}

/** The URL fallback token, read from its one variable, and only once one sets it: an instance that never set it has nothing to move. */
function listFallbackTokenEnvKeys(env: ConnectionBootOptions["env"]): EnvKey[] {
  const secret = readEnvValue(env, FALLBACK_TOKEN_KEY);
  if (secret === undefined) {
    return [];
  }
  return [
    {
      type: ConnectionTypes.GITHUB,
      host: GITHUB_API_ORIGIN,
      variables: [FALLBACK_TOKEN_KEY],
      isUnnamed: false,
      secret,
    },
  ];
}

/**
 * A URL fallback token in use serves nobody until a check reads its owner:
 * the first boot's seal, and a token whose earlier check never got that far,
 * ask for one. Nothing is queued while one already waits.
 */
async function requestFallbackTokenOwner(
  options: ConnectionBootOptions,
): Promise<void> {
  const row = await options.connections.findFallbackToken();
  if (row === undefined || row.ownerId !== undefined) {
    return;
  }
  await options.connections.requestRecheck(ConnectionTypes.GITHUB, new Date());
}

function refuseWithoutSettingsKey(
  keyRef: string,
  problem: string,
): Result<undefined, ConnectionBootRefusal> {
  return {
    ok: false,
    error: {
      issues: [
        `${keyRef}: ${problem}. Connections are sealed under this key: generate one with \`openssl rand -base64 32\` and set ${keyRef} in the worker's and the api's environment`,
      ],
    },
  };
}

async function resealUnderCurrentRef(
  options: ConnectionBootOptions,
): Promise<Result<undefined, ConnectionBootRefusal>> {
  const outcome = await options.connections.reseal({
    keyProvider: options.keyProvider,
    keyRef: options.keyRef,
  });
  if (!outcome.ok) {
    return refuseWithoutSettingsKey(options.keyRef, outcome.error.message);
  }

  if (outcome.value.resealed > 0) {
    options.log.info("Connections re-sealed under the current key ref", {
      count: outcome.value.resealed,
      keyRef: options.keyRef,
    });
  }
  for (const row of outcome.value.unopenable) {
    options.log.warn(
      "a Connection sealed under an older key ref does not open, so it stays as it is: set the older key again, or save the Connection's secret again",
      { connectionType: row.type, connectionId: row.id },
    );
    // Only a live row moves: a retired or pending one keeps its state.
    await options.connections.markUnopenable(
      row.id,
      UNOPENABLE_ERRORS[UnopenableReasons.SEAL],
    );
  }
  return { ok: true, value: undefined };
}

/**
 * A failing row that opens now asks for its check, so setting back the
 * settings key a row was sealed under is enough: a passing check puts it
 * back in use. A row saved for another host does not open and asks
 * nothing; the store refuses a check too soon after the last or while one
 * waits.
 */
async function requestChecksOfFailingRows(
  options: ConnectionBootOptions,
): Promise<void> {
  const rows = await options.connections.listSealed();
  for (const row of rows) {
    if (row.state !== ConnectionStates.FAILING) {
      continue;
    }
    const opened = await openSealedRow(
      row,
      options.keyProvider,
      options.fileGenerator,
    );
    if (opened.ok) {
      await options.connections.requestRecheck(row.type, new Date());
    }
  }
}

/** Records that a type's variable was read. Written after the seal, so a boot that stops between the two reads the variable again and finds the row it sealed. */
async function markTypeRead(
  settings: ConnectionBootOptions["settings"],
  type: ConnectionType,
): Promise<void> {
  for (let attempt = 0; attempt < MARK_ATTEMPTS; attempt += 1) {
    const reading = await settings.read();
    if (listReadTypes(reading).has(type)) {
      return;
    }
    const saved = await settings.save({
      change: {
        kind: SettingChangeKinds.ADD_ENTRY,
        listKey: ENV_KEYS_READ_SETTING_KEY,
        entryKey: type,
        value: null,
      },
      readRevision: reading.revision,
    });
    if (saved.ok || saved.error === SettingSaveFailures.ENTRY_EXISTS) {
      return;
    }
  }
  throw new Error(
    `connections boot: could not record that the ${type} key variable was read`,
  );
}

async function sealEnvKey(
  options: ConnectionBootOptions,
  key: EnvKey,
): Promise<Result<undefined, ConnectionBootRefusal>> {
  if (key.isUnnamed) {
    options.log.warn(
      "generator.apiKeyEnv is not an environment variable name, so no provider key was read from the environment",
      { connectionType: key.type },
    );
  }
  if (key.secret !== undefined) {
    const saved = await options.connections.saveFirstActive({
      type: key.type,
      host: key.host,
      secret: key.secret,
      keyProvider: options.keyProvider,
      keyRef: options.keyRef,
    });
    if (!saved.ok) {
      return refuseWithoutSettingsKey(options.keyRef, saved.error.message);
    }
    if (saved.value !== undefined) {
      options.log.info(
        "the secret the environment held is now sealed in its Connection",
        {
          connectionType: key.type,
          connectionId: saved.value.id,
          variables: key.variables,
        },
      );
      // Checked like a secret an Operator saves: a revoked token or a
      // mistyped site turns the row failing instead of reading active.
      await options.connections.requestRecheck(key.type, new Date());
    }
  }

  await markTypeRead(options.settings, key.type);
  return { ok: true, value: undefined };
}

/** Each provider key variable still set after its one reading: named by the variable, every boot. */
function warnAboutLeftoverVariables(
  options: ConnectionBootOptions,
  provider: Provider,
  readTypes: ReadonlySet<string>,
): void {
  for (const type of EVERY_PROVIDER_TYPE) {
    const variable = nameProviderKeyVariable(
      type,
      options.fileGenerator,
      provider,
    );
    const isLeftover =
      readTypes.has(type) && readEnvValue(options.env, variable) !== undefined;
    if (isLeftover) {
      options.log.warn(
        `${variable} is still set and no longer read: the ${type} Connection holds the provider's key, so a change to the variable changes nothing; remove it from the environment`,
        { connectionType: type, variable },
      );
    }
  }
}

/** Each tracker variable still set after its type's one reading: named by the variable, every boot. */
function warnAboutLeftoverTrackerVariables(
  options: ConnectionBootOptions,
  trackerKeys: readonly EnvKey[],
  readTypes: ReadonlySet<string>,
): void {
  for (const key of trackerKeys.filter((entry) => readTypes.has(entry.type))) {
    const missingVariables = key.variables.filter(
      (variable) => readEnvValue(options.env, variable) === undefined,
    );
    for (const variable of key.variables) {
      if (readEnvValue(options.env, variable) === undefined) {
        continue;
      }
      if (missingVariables.length === 0) {
        options.log.warn(
          `${variable} is still set and no longer read: the ${key.type} credential is read only from its Connection, so a change to the variable changes nothing; remove it from the environment`,
          { connectionType: key.type, variable },
        );
        continue;
      }
      options.log.warn(
        `${variable} is still set and no longer read: ${missingVariables.join(" and ")} was not set when the worker read the ${key.type} credential, so nothing was sealed; connect ${key.type} on the Connections page and remove ${variable} from the environment`,
        { connectionType: key.type, variable, missingVariables },
      );
    }
  }
}

/**
 * Runs after the first-boot copy of Instance settings. Refused only when a
 * secret must be sealed or opened and the settings key does not resolve: an
 * instance with no Connection and no key in its environment boots without one.
 */
export async function prepareConnections(
  options: ConnectionBootOptions,
): Promise<Result<undefined, ConnectionBootRefusal>> {
  const reading = await options.settings.read();
  const { provider } = readGeneratorSettings(reading.settings).values;
  const readTypes = listReadTypes(reading);
  const trackerKeys = [
    ...listTrackerEnvKeys(options.env, options.contextSources),
    ...listFallbackTokenEnvKeys(options.env),
  ];
  const envKeys = [
    findEnvKey(options, provider, readTypes),
    ...trackerKeys.filter((key) => !readTypes.has(key.type)),
  ].filter((key) => key !== undefined);

  const sealed = await options.connections.listSealed();
  const needsSettingsKey =
    sealed.length > 0 || envKeys.some((key) => key.secret !== undefined);
  if (needsSettingsKey) {
    const key = await options.keyProvider.resolveKey(options.keyRef);
    if (!key.ok) {
      return refuseWithoutSettingsKey(options.keyRef, key.error.message);
    }
    const resealed = await resealUnderCurrentRef(options);
    if (!resealed.ok) {
      return resealed;
    }
    await requestChecksOfFailingRows(options);
  }

  for (const envKey of envKeys) {
    const sealedKey = await sealEnvKey(options, envKey);
    if (!sealedKey.ok) {
      return sealedKey;
    }
  }

  await requestFallbackTokenOwner(options);

  const readNow = listReadTypes(await options.settings.read());
  warnAboutLeftoverVariables(options, provider, readNow);
  warnAboutLeftoverTrackerVariables(options, trackerKeys, readNow);
  return { ok: true, value: undefined };
}
