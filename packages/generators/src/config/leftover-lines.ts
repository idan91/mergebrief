// The config-file lines a boot names: each moved key the file still sets, a
// line naming a Connection's variable only once the worker read that type,
// which the worker and the api both log, and the generator's provider or
// model while the file's differs from the stored one, which only the worker
// logs.
import { ConnectionTypes, type ConnectionType, type Provider } from "types";
import type { GeneratorConfig } from "./generator-config";
import {
  FILE_ONLY_GENERATOR_KEYS,
  findConnectionType,
} from "./generator-settings";
import {
  describeLeftoverLine,
  listMovedConfigKeys,
  type MovedConfigKey,
} from "./instance-config";

const API_KEY_LINE = "generator.apiKeyEnv";
const PROVIDER_LINE = "generator.provider";
const MODEL_LINE = "generator.model";
const BASE_URL_LINE = "generator.baseUrl";

/** Each tracker entry that names a Connection's variables, and that Connection's type. */
const TRACKER_LINE_TYPES: Partial<Record<MovedConfigKey, ConnectionType>> = {
  "contextSources.notion": ConnectionTypes.NOTION,
  "contextSources.jira": ConnectionTypes.JIRA,
};

/** What the Connections and the read list hold when a boot names the lines. */
export interface ConnectionLineState {
  /** The types whose variables the worker read for the last time. */
  readonly readTypes: ReadonlySet<string>;
  /** The types holding an `active` or `failing` row. */
  readonly liveTypes: ReadonlySet<string>;
}

/** The provider and model the stored generator row chooses. */
export interface StoredGeneratorChoice {
  readonly provider: Provider;
  readonly model: string | undefined;
}

function isConnectionLine(key: MovedConfigKey): boolean {
  return key === API_KEY_LINE || TRACKER_LINE_TYPES[key] !== undefined;
}

function findLineType(
  key: MovedConfigKey,
  file: GeneratorConfig,
): ConnectionType | undefined {
  if (key === API_KEY_LINE) {
    return findConnectionType(file.provider);
  }
  return TRACKER_LINE_TYPES[key];
}

function describeUnheldLine(key: MovedConfigKey, type: ConnectionType): string {
  return `${key} is no longer read: the worker reads the ${type} variables once and no ${type} Connection holds a secret from them, so a change to it changes nothing; connect ${type} on the Connections page and remove the line from mergebrief.config.yaml`;
}

/**
 * The boot warning for each moved key the file still sets. A line that names
 * a Connection's variable is named only once the worker read that type, so a
 * boot refused before the read never calls it read, and it says a Connection
 * holds the secret only while one does.
 */
export function describeLeftoverLines(
  fileKeys: ReadonlySet<string>,
  file: GeneratorConfig,
  state: ConnectionLineState,
): string[] {
  const lines: string[] = [];
  for (const key of listMovedConfigKeys(fileKeys)) {
    if (!isConnectionLine(key)) {
      lines.push(describeLeftoverLine(key));
      continue;
    }
    const type = findLineType(key, file);
    if (type === undefined || !state.readTypes.has(type)) {
      continue;
    }
    lines.push(
      state.liveTypes.has(type)
        ? describeLeftoverLine(key)
        : describeUnheldLine(key, type),
    );
  }
  return lines;
}

/** Whether the file sets the generator's provider and names another than the stored one. */
function isOtherProviderLine(
  fileKeys: ReadonlySet<string>,
  file: GeneratorConfig,
  stored: StoredGeneratorChoice,
): boolean {
  return fileKeys.has(PROVIDER_LINE) && file.provider !== stored.provider;
}

/**
 * Whether the file names the stored provider and sets another model than the
 * stored one. Under another provider the provider's line covers the model.
 */
function isOtherModelLine(
  fileKeys: ReadonlySet<string>,
  file: GeneratorConfig,
  stored: StoredGeneratorChoice,
): boolean {
  return (
    file.provider === stored.provider &&
    fileKeys.has(MODEL_LINE) &&
    file.model !== stored.model
  );
}

/**
 * The file's provider's Connection type while its `baseUrl` is that
 * Connection's host, which the file still decides under another provider.
 */
function findBaseUrlConnectionType(
  file: GeneratorConfig,
): ConnectionType | undefined {
  const hasBaseUrl = "baseUrl" in file && file.baseUrl !== undefined;
  return hasBaseUrl ? findConnectionType(file.provider) : undefined;
}

/** The file-only lines a provider other than the stored one stops, named in the warning. */
function describeUnreadFileOnlyLines(
  fileKeys: ReadonlySet<string>,
  readLines: ReadonlySet<string>,
): string {
  const fileOnly = FILE_ONLY_GENERATOR_KEYS.map(
    (key) => `generator.${key}`,
  ).filter((path) => fileKeys.has(path) && !readLines.has(path));
  if (fileOnly.length === 0) {
    return "its provider-only keys are";
  }
  const verb = fileOnly.length === 1 ? "is" : "are";
  return `${fileOnly.join(", ")} ${verb}`;
}

/**
 * The way out for a provider line. Deleting the block is the remedy unless
 * its `baseUrl` is still another Connection's host, which the warning says,
 * naming the key and never its value.
 */
function describeProviderRemedy(
  baseUrlType: ConnectionType | undefined,
): string {
  if (baseUrlType === undefined) {
    return "delete the whole generator block from mergebrief.config.yaml";
  }
  return `${BASE_URL_LINE} is still read as the ${baseUrlType} Connection's host, so keep the generator block while that Connection is used, and delete the whole block from mergebrief.config.yaml once it is not`;
}

/**
 * The way out for a model line. The block's other keys are in effect, a
 * `baseUrl` among them, so it never asks for the block's deletion. With no
 * stored model the provider's default runs, and the line is removed.
 */
function describeModelLine(stored: StoredGeneratorChoice): string {
  if (stored.model === undefined) {
    return `${MODEL_LINE} names a model while Instance settings run the provider's default, which decide the model; remove the ${MODEL_LINE} line from mergebrief.config.yaml`;
  }
  return `${MODEL_LINE} names another model than Instance settings run, which decide the model; set ${MODEL_LINE} in mergebrief.config.yaml to the model Instance settings run`;
}

/**
 * The worker's boot warning for a file whose generator names another
 * provider or model than the stored one: once per line, never the model's
 * text, nor a `baseUrl`'s. The provider line never asks to match the stored
 * provider, since the other provider's own keys fail the stored one's strict
 * block, nor to remove that one line, which the block's schema needs.
 */
export function describeOtherGeneratorLines(
  fileKeys: ReadonlySet<string>,
  file: GeneratorConfig,
  stored: StoredGeneratorChoice,
): string[] {
  const lines: string[] = [];
  if (isOtherProviderLine(fileKeys, file, stored)) {
    const baseUrlType = findBaseUrlConnectionType(file);
    const readLines = new Set(baseUrlType === undefined ? [] : [BASE_URL_LINE]);
    const unread = describeUnreadFileOnlyLines(fileKeys, readLines);
    lines.push(
      `${PROVIDER_LINE} names ${file.provider} while Instance settings run ${stored.provider}, which decide the provider, so ${unread} not read while it does; ${describeProviderRemedy(baseUrlType)}`,
    );
  }
  if (isOtherModelLine(fileKeys, file, stored)) {
    lines.push(describeModelLine(stored));
  }
  return lines;
}
