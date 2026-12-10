import type { InstanceConfigKeyView } from "contract";
import {
  findContextSources,
  resolveCredentialVariables,
  type CredentialVariable,
  type CredentialVariables,
  type LoadedInstanceConfig,
} from "generators/instance-config";
import { Providers, type Provider } from "generators/generator-config";
import { FALLBACK_TOKEN_KEY } from "github";
import {
  InstanceConfigKeys,
  type InstanceConfigKey,
} from "types/instance-config";
import {
  describeKey,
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

/**
 * Connections: each credential names the variable that holds it, never a
 * value. `provider` is the one the Instance settings hold. A provider's key
 * lives in the file only while that provider is the stored one, the file's
 * block names it too, and the file names the key's variable.
 */
export function describeCredentialKeys(
  context: KeyContext,
  config: LoadedConfig,
  provider: Provider,
): readonly InstanceConfigKeyView[] {
  const variables = resolveCredentialVariables(config, provider);
  const fileNamesProvider = config.generator.provider === provider;
  const providerKey = (
    key: InstanceConfigKey,
    owner: Provider,
    credential: CredentialVariable,
  ): InstanceConfigKeyView => {
    const readsFile = fileNamesProvider && owner === provider;
    const path = readsFile ? API_KEY_ENV_PATH : null;
    return describeKey(context, key, path, toVariable(credential));
  };

  return [
    providerKey(
      InstanceConfigKeys.ANTHROPIC_KEY,
      Providers.ANTHROPIC,
      variables.anthropicKey,
    ),
    providerKey(
      InstanceConfigKeys.OPENAI_KEY,
      Providers.OPENAI,
      variables.openaiKey,
    ),
    providerKey(
      InstanceConfigKeys.OPENROUTER_KEY,
      Providers.OPENROUTER,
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

/** Link fetching: which links the fetcher may read, and how much text a prompt carries. */
export function describeLinkFetchKeys(
  context: KeyContext,
  config: LoadedConfig,
): readonly InstanceConfigKeyView[] {
  const policy = config.linkFetch;
  return [
    describeKey(
      context,
      InstanceConfigKeys.LINK_FETCH_MODE,
      "linkFetch.mode",
      toScalar(policy.mode),
    ),
    describeKey(
      context,
      InstanceConfigKeys.LINK_FETCH_HOSTS,
      "linkFetch.hosts",
      policy.hosts.length === 0 ? undefined : toList(policy.hosts),
    ),
    describeKey(
      context,
      InstanceConfigKeys.LINK_FETCH_MAX_CHARS,
      "linkFetch.maxTotalChars",
      toScalar(policy.maxTotalChars),
    ),
  ];
}
