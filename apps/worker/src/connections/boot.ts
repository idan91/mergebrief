// What boot does to Connections once the schema is current, before the first
// settings reading: require the settings key when a secret must be sealed or
// opened, re-seal rows under an older key ref, and seal the provider key the
// environment held before Connections, once per provider.
import {
  findConnectionType,
  nameProviderKeyVariable,
  readGeneratorSettings,
  resolveConnectionHost,
} from "generators/generator-settings";
import {
  ENV_KEYS_READ_SETTING_KEY,
  SettingChangeKinds,
  SettingSaveFailures,
  type InstanceSettingsReading,
} from "persistence";
import { ConnectionTypes, type ConnectionType } from "types/connections";
import type { Provider } from "types/generator-config";
import type { Result } from "types/utils";
import type { ConnectionBootOptions, ConnectionBootRefusal } from "./types";

/** A save that loses to another process's save of the list reads again; three workers booting at once settle in this many. */
const MARK_ATTEMPTS = 3;

const EVERY_CONNECTION_TYPE: readonly ConnectionType[] =
  Object.values(ConnectionTypes);

/** The provider key the environment still holds for a type this boot reads. */
interface EnvKey {
  readonly type: ConnectionType;
  /** Absent when the file's `apiKeyEnv` is not shaped like a variable name. */
  readonly variable: string | undefined;
  /** Absent when the variable is unset or empty. */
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
  return { type, variable, secret: readEnvValue(options.env, variable) };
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
  }
  return { ok: true, value: undefined };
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
  if (key.variable === undefined) {
    options.log.warn(
      "generator.apiKeyEnv is not an environment variable name, so no provider key was read from the environment",
      { connectionType: key.type },
    );
  }
  if (key.secret !== undefined) {
    const saved = await options.connections.saveFirstActive({
      type: key.type,
      host: resolveConnectionHost(key.type, options.fileGenerator),
      secret: key.secret,
      keyProvider: options.keyProvider,
      keyRef: options.keyRef,
    });
    if (!saved.ok) {
      return refuseWithoutSettingsKey(options.keyRef, saved.error.message);
    }
    if (saved.value !== undefined) {
      options.log.info(
        "the provider key the environment held is now sealed in its Connection",
        {
          connectionType: key.type,
          connectionId: saved.value.id,
          variable: key.variable,
        },
      );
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
  for (const type of EVERY_CONNECTION_TYPE) {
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
  const envKey = findEnvKey(options, provider, readTypes);

  const sealed = await options.connections.listSealed();
  const needsSettingsKey = sealed.length > 0 || envKey?.secret !== undefined;
  if (needsSettingsKey) {
    const key = await options.keyProvider.resolveKey(options.keyRef);
    if (!key.ok) {
      return refuseWithoutSettingsKey(options.keyRef, key.error.message);
    }
    const resealed = await resealUnderCurrentRef(options);
    if (!resealed.ok) {
      return resealed;
    }
  }

  if (envKey !== undefined) {
    const sealedKey = await sealEnvKey(options, envKey);
    if (!sealedKey.ok) {
      return sealedKey;
    }
  }

  const readNow = listReadTypes(await options.settings.read());
  warnAboutLeftoverVariables(options, provider, readNow);
  return { ok: true, value: undefined };
}
