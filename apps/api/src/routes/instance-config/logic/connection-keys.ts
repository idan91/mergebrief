import type { InstanceConfigKeyView } from "contract";
import {
  findContextSources,
  resolveCredentialVariables,
  type CredentialVariable,
  type CredentialVariables,
  type LoadedInstanceConfig,
} from "generators/instance-config";
import { FALLBACK_TOKEN_KEY } from "github";
import type { ConnectionSummary } from "persistence";
import {
  ConnectionStates,
  ConnectionTypes,
  type ConnectionState,
  type ConnectionType,
} from "types/connections";
import type { Provider } from "types/generator-config";
import type { LinkFetchPolicy } from "types/link-fetch";
import {
  ConfigValueTypes,
  InstanceConfigKeys,
  type InstanceConfigKey,
} from "types/instance-config";
import {
  describeKey,
  describeMovedKey,
  describeStoredKey,
  renderFlow,
  toList,
  toOptional,
  toScalar,
  toVariable,
  type KeyContext,
} from "./values";

type LoadedConfig = LoadedInstanceConfig["config"];

const API_KEY_ENV_PATH = "generator.apiKeyEnv";
const NOTION_PATH = "contextSources.notion";
const JIRA_PATH = "contextSources.jira";

/** The states of a row whose key the provider is sent. */
const LIVE_STATES: readonly ConnectionState[] = [
  ConnectionStates.ACTIVE,
  ConnectionStates.FAILING,
];
/** A type with one of these never has its variable read again: the worker seals no key over it. */
const HELD_STATES: readonly ConnectionState[] = [
  ...LIVE_STATES,
  ConnectionStates.RETIRED,
];

/** What the provider keys' rows read besides the file: the database's Connections and the api's own environment, by name only. */
export interface ProviderKeyHomes {
  readonly connections: readonly ConnectionSummary[];
  /** The Connection types whose key variable the worker read for the last time. */
  readonly keyVariablesRead: ReadonlySet<string>;
  /** The provider key variables this process's environment sets. */
  readonly setVariables: ReadonlySet<string>;
}

function holdsState(
  homes: ProviderKeyHomes,
  type: ConnectionType,
  states: readonly ConnectionState[],
): boolean {
  return homes.connections.some(
    (row) => row.type === type && states.includes(row.state),
  );
}

/**
 * Connections: each credential names the variable that holds it, never a
 * value. `provider` is the one the Instance settings hold. A provider's key
 * a Connection holds lives in the database and is never shown; so does one
 * whose variable the worker read for the last time, set or not. Until then
 * the row names the variable the worker will read: the file's while that
 * provider is the stored one and the file's block names it too.
 */
export function describeCredentialKeys(
  context: KeyContext,
  config: LoadedConfig,
  provider: Provider,
  homes: ProviderKeyHomes,
): readonly InstanceConfigKeyView[] {
  const variables = resolveCredentialVariables(config, provider);
  const fileNamesProvider = config.generator.provider === provider;
  const providerKey = (
    key: InstanceConfigKey,
    owner: ConnectionType,
    credential: CredentialVariable,
  ): InstanceConfigKeyView => {
    const readsFile = fileNamesProvider && owner === provider;
    const isMoved =
      homes.keyVariablesRead.has(owner) ||
      holdsState(homes, owner, HELD_STATES);
    if (!isMoved) {
      const path = readsFile ? API_KEY_ENV_PATH : null;
      return describeKey(context, key, path, toVariable(credential));
    }
    const moved = describeHeldKey(context, key, {
      isLive: holdsState(homes, owner, LIVE_STATES),
      namesFileLine: config.generator.provider === owner,
    });
    const { name } = credential;
    return name !== undefined && homes.setVariables.has(name)
      ? { ...moved, leftoverVariable: name }
      : moved;
  };

  return [
    providerKey(
      InstanceConfigKeys.ANTHROPIC_KEY,
      ConnectionTypes.ANTHROPIC,
      variables.anthropicKey,
    ),
    providerKey(
      InstanceConfigKeys.OPENAI_KEY,
      ConnectionTypes.OPENAI,
      variables.openaiKey,
    ),
    providerKey(
      InstanceConfigKeys.OPENROUTER_KEY,
      ConnectionTypes.OPENROUTER,
      variables.openrouterKey,
    ),
    ...describeContextSourceKeys(context, config, variables),
    describeKey(
      context,
      InstanceConfigKeys.URL_FALLBACK_TOKEN,
      null,
      toVariable({ name: FALLBACK_TOKEN_KEY }),
    ),
  ];
}

interface HeldKey {
  /** Whether a Connection holds a key the provider is sent. */
  readonly isLive: boolean;
  /** Whether the file's block names this key's provider, so its `apiKeyEnv` line was this key's. */
  readonly namesFileLine: boolean;
}

/** A provider key out of the environment: withheld while a Connection holds it, no value while none does. */
function describeHeldKey(
  context: KeyContext,
  key: InstanceConfigKey,
  held: HeldKey,
): InstanceConfigKeyView {
  const value = held.isLive ? { type: ConfigValueTypes.WITHHELD } : undefined;
  return held.namesFileLine
    ? describeMovedKey(context, key, API_KEY_ENV_PATH, value)
    : describeStoredKey(key, value);
}

/** Notion and Jira: no value at all while the file lists no entry of that type. */
function describeContextSourceKeys(
  context: KeyContext,
  config: LoadedConfig,
  variables: CredentialVariables,
): readonly InstanceConfigKeyView[] {
  const jira = findContextSources(config).jira;
  return [
    describeKey(
      context,
      InstanceConfigKeys.NOTION_TOKEN,
      `${NOTION_PATH}.tokenEnv`,
      toOptional(variables.notionToken, toVariable),
    ),
    describeKey(
      context,
      InstanceConfigKeys.JIRA_TOKEN,
      `${JIRA_PATH}.tokenEnv`,
      toOptional(variables.jiraToken, toVariable),
    ),
    describeKey(
      context,
      InstanceConfigKeys.JIRA_EMAIL,
      `${JIRA_PATH}.emailEnv`,
      toOptional(variables.jiraEmail, toVariable),
    ),
    describeKey(
      context,
      InstanceConfigKeys.JIRA_SITE,
      `${JIRA_PATH}.site`,
      toOptional(jira?.site, toScalar),
    ),
    describeKey(
      context,
      InstanceConfigKeys.JIRA_LINK_HOSTS,
      `${JIRA_PATH}.linkHosts`,
      toOptional(jira?.linkHosts, toList),
    ),
  ];
}

/** Trackers: the boards every repo reads by default, and whether sibling repos' issues resolve. */
export function describeTrackerKeys(
  context: KeyContext,
  config: LoadedConfig,
): readonly InstanceConfigKeyView[] {
  const lines = config.trackers.map(({ kind, ...fields }) =>
    Object.keys(fields).length === 0 ? kind : `${kind}: ${renderFlow(fields)}`,
  );
  return [
    describeKey(
      context,
      InstanceConfigKeys.TRACKERS,
      "trackers",
      toList(lines),
    ),
    describeKey(
      context,
      InstanceConfigKeys.SIBLING_REPOS,
      "trackers.github.siblingRepos",
      toScalar(config.siblingRepos),
    ),
  ];
}

/**
 * Link fetching: which links the fetcher may read, and how much text a
 * prompt carries, as the Instance settings hold it and the worker reads it.
 */
export function describeLinkFetchKeys(
  context: KeyContext,
  policy: LinkFetchPolicy,
): readonly InstanceConfigKeyView[] {
  return [
    describeMovedKey(
      context,
      InstanceConfigKeys.LINK_FETCH_MODE,
      "linkFetch.mode",
      toScalar(policy.mode),
    ),
    describeMovedKey(
      context,
      InstanceConfigKeys.LINK_FETCH_HOSTS,
      "linkFetch.hosts",
      policy.hosts.length === 0 ? undefined : toList(policy.hosts),
    ),
    describeMovedKey(
      context,
      InstanceConfigKeys.LINK_FETCH_MAX_CHARS,
      "linkFetch.maxTotalChars",
      toScalar(policy.maxTotalChars),
    ),
  ];
}
