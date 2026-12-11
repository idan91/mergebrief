// The config-file lines a boot names as no longer read: each moved key the
// file still sets, a line naming a Connection's variable only once the worker
// read that type, and the generator's provider or model while the file's
// differs from the stored one. The worker and the api log the same lines.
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
export function isOtherProviderLine(
  fileKeys: ReadonlySet<string>,
  file: GeneratorConfig,
  stored: StoredGeneratorChoice,
): boolean {
  return fileKeys.has(PROVIDER_LINE) && file.provider !== stored.provider;
}

/** Whether the file sets the generator's model and names another than the stored one. */
export function isOtherModelLine(
  fileKeys: ReadonlySet<string>,
  file: GeneratorConfig,
  stored: StoredGeneratorChoice,
): boolean {
  return fileKeys.has(MODEL_LINE) && file.model !== stored.model;
}

/**
 * The boot warning for a file whose generator names another provider or
 * model than the stored one: once per line, never the model's text. The
 * file-only keys are read only while the file names the stored provider.
 */
export function describeOtherGeneratorLines(
  fileKeys: ReadonlySet<string>,
  file: GeneratorConfig,
  stored: StoredGeneratorChoice,
): string[] {
  const lines: string[] = [];
  if (isOtherProviderLine(fileKeys, file, stored)) {
    const fileOnly = FILE_ONLY_GENERATOR_KEYS.map(
      (key) => `generator.${key}`,
    ).filter((path) => fileKeys.has(path));
    const unread =
      fileOnly.length > 0
        ? `, and neither are ${fileOnly.join(", ")}, which are read only while the file names the provider in effect`
        : "";
    lines.push(
      `${PROVIDER_LINE} names ${file.provider} while Instance settings run ${stored.provider}, so the line is no longer read${unread}; choose the provider in Instance settings and remove the line from mergebrief.config.yaml`,
    );
  }
  if (isOtherModelLine(fileKeys, file, stored)) {
    lines.push(
      `${MODEL_LINE} names another model than Instance settings run, so the line is no longer read; choose the model in Instance settings and remove the line from mergebrief.config.yaml`,
    );
  }
  return lines;
}
