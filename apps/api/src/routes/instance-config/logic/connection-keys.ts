import type { InstanceConfigKeyView } from "contract";
import {
  findContextSources,
  listMovedConfigKeys,
  resolveCredentialVariables,
  type CredentialVariable,
  type CredentialVariables,
  type LoadedInstanceConfig,
} from "generators/instance-config";
import { readJiraSite } from "generators/tracker-connections";
import type { TrackerConfig } from "generators/trackers";
import { FALLBACK_TOKEN_KEY } from "github";
import type { ConnectionSummary } from "persistence";
import {
  ConnectionStates,
  ConnectionTypes,
  TrackerConnectionTypes,
  type ConnectionState,
  type ConnectionType,
  type TrackerConnectionType,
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
const TRACKERS_PATH = "trackers";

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

/** What the credential keys' rows read besides the file: the database's Connections and the api's own environment, by name only. */
export interface ProviderKeyHomes {
  readonly connections: readonly ConnectionSummary[];
  /** The Jira site's link hosts as the Instance settings hold them. */
  readonly jiraLinkHosts: readonly string[];
  /** The Connection types whose key variable the worker read for the last time. */
  readonly keyVariablesRead: ReadonlySet<string>;
  /** The provider key variables and the URL fallback token's this process's environment sets. */
  readonly setVariables: ReadonlySet<string>;
}

/** Whether a type's variable will never be read again: the worker read it, or a Connection holds or held its secret. */
function isMovedType(homes: ProviderKeyHomes, type: ConnectionType): boolean {
  return (
    homes.keyVariablesRead.has(type) || holdsState(homes, type, HELD_STATES)
  );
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
    if (!isMovedType(homes, owner)) {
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
    ...describeContextSourceKeys(context, config, variables, homes),
    describeFallbackTokenKey(context, homes),
  ];
}

/**
 * The URL fallback token: the variable the worker's first boot reads until
 * then, and the github Connection's from then on, withheld while a live row
 * holds it and the still-set variable named as the leftover.
 */
function describeFallbackTokenKey(
  context: KeyContext,
  homes: ProviderKeyHomes,
): InstanceConfigKeyView {
  const key = InstanceConfigKeys.URL_FALLBACK_TOKEN;
  if (!isMovedType(homes, ConnectionTypes.GITHUB)) {
    return describeKey(
      context,
      key,
      null,
      toVariable({ name: FALLBACK_TOKEN_KEY }),
    );
  }
  const isLive = holdsState(homes, ConnectionTypes.GITHUB, LIVE_STATES);
  const stored = describeStoredKey(
    key,
    isLive ? { type: ConfigValueTypes.WITHHELD } : undefined,
  );
  return homes.setVariables.has(FALLBACK_TOKEN_KEY)
    ? { ...stored, leftoverVariable: FALLBACK_TOKEN_KEY }
    : stored;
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

/** The site a live Jira Connection is sealed for. */
function findLiveJiraSite(homes: ProviderKeyHomes): string | undefined {
  const live = homes.connections.find(
    (row) =>
      row.type === TrackerConnectionTypes.JIRA &&
      LIVE_STATES.includes(row.state),
  );
  return live === undefined ? undefined : readJiraSite(live.host);
}

/**
 * Notion and Jira. Until the worker read a type's variables, each key names
 * its variable as the file's entry does, with no value while the file lists
 * no entry of that type. From then on the Connection holds them: the token
 * and the email withheld while a live row holds them, the site the row's
 * own, and the file's whole entry the leftover. The link hosts are always
 * the database's, copied from the file on the first boot.
 */
function describeContextSourceKeys(
  context: KeyContext,
  config: LoadedConfig,
  variables: CredentialVariables,
  homes: ProviderKeyHomes,
): readonly InstanceConfigKeyView[] {
  const jira = findContextSources(config).jira;
  const heldKey = (
    key: InstanceConfigKey,
    type: TrackerConnectionType,
    path: string,
  ): InstanceConfigKeyView => {
    const isLive = holdsState(homes, type, LIVE_STATES);
    const value = isLive ? { type: ConfigValueTypes.WITHHELD } : undefined;
    return describeMovedKey(context, key, path, value);
  };
  const notionToken = isMovedType(homes, TrackerConnectionTypes.NOTION)
    ? heldKey(
        InstanceConfigKeys.NOTION_TOKEN,
        TrackerConnectionTypes.NOTION,
        NOTION_PATH,
      )
    : describeKey(
        context,
        InstanceConfigKeys.NOTION_TOKEN,
        `${NOTION_PATH}.tokenEnv`,
        toOptional(variables.notionToken, toVariable),
      );
  const jiraKeys = isMovedType(homes, TrackerConnectionTypes.JIRA)
    ? [
        heldKey(
          InstanceConfigKeys.JIRA_TOKEN,
          TrackerConnectionTypes.JIRA,
          JIRA_PATH,
        ),
        heldKey(
          InstanceConfigKeys.JIRA_EMAIL,
          TrackerConnectionTypes.JIRA,
          JIRA_PATH,
        ),
        describeMovedKey(
          context,
          InstanceConfigKeys.JIRA_SITE,
          JIRA_PATH,
          toOptional(findLiveJiraSite(homes), toScalar),
        ),
      ]
    : [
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
      ];
  const { jiraLinkHosts } = homes;
  return [
    notionToken,
    ...jiraKeys,
    describeMovedKey(
      context,
      InstanceConfigKeys.JIRA_LINK_HOSTS,
      JIRA_PATH,
      jiraLinkHosts.length === 0 ? undefined : toList(jiraLinkHosts),
    ),
  ];
}

/** The first tracker line the file still sets, which the page asks to have removed. */
function findTrackerLeftover(context: KeyContext): string | undefined {
  return listMovedConfigKeys(context.fileKeys).find((key) =>
    key.startsWith(`${TRACKERS_PATH}.`),
  );
}

/**
 * Trackers: the boards every repo reads by default, as the Instance settings
 * hold them, and whether sibling repos' issues resolve, which stays the
 * file's.
 */
export function describeTrackerKeys(
  context: KeyContext,
  config: LoadedConfig,
  trackers: readonly TrackerConfig[],
): readonly InstanceConfigKeyView[] {
  const lines = trackers.map(({ kind, ...fields }) =>
    Object.keys(fields).length === 0 ? kind : `${kind}: ${renderFlow(fields)}`,
  );
  const value = lines.length === 0 ? undefined : toList(lines);
  const leftover = findTrackerLeftover(context);
  return [
    leftover === undefined
      ? describeStoredKey(InstanceConfigKeys.TRACKERS, value)
      : describeMovedKey(context, InstanceConfigKeys.TRACKERS, leftover, value),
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
