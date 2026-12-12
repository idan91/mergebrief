import {
  ProviderConnectionTypes,
  type ProviderConnectionType,
} from "types/connections";
import type { Provider } from "types/generator-config";
import type { Result } from "types/utils";
import type { ConfigError } from "../contract/errors";
import { ENV_VAR_NAME } from "./consts";
import {
  ContextSourceTypes,
  DEFAULT_JIRA_EMAIL_ENV,
  DEFAULT_JIRA_TOKEN_ENV,
  DEFAULT_NOTION_TOKEN_ENV,
  type ContextSourcesConfig,
} from "./context-sources";
import { nameProviderKeyVariable } from "./generator-settings";
import {
  DEFAULT_INSTANCE_POLICY,
  parseInstancePolicyRoot,
  type LoadedInstancePolicy,
} from "./instancePolicy";
import {
  loadGeneratorConfig,
  parseGeneratorConfigRoot,
  type LoadedGeneratorConfig,
} from "./loader";
import { readConfigRoot, type ConfigRoot } from "./readRoot";

/** The whole Instance config one process read, and which of its keys the file sets. */
export interface LoadedInstanceConfig {
  readonly policy: LoadedInstancePolicy;
  readonly config: LoadedGeneratorConfig;
  /**
   * Every dotted path the file sets up to three segments deep, such as
   * `spend.maxGenerationsPerDay`; a deeper key is named by its three-segment
   * prefix. A list entry is named by its `type` or `kind`, so a Jira context
   * source's site is `contextSources.jira.site`. `x-` keys are left out.
   */
  readonly fileKeys: ReadonlySet<string>;
}

/**
 * Config-file keys whose setting moved into the database, as Instance
 * settings or as a Connection: `generator.apiKeyEnv` and each context
 * source entry, named whole because its `site` is required by the entry, and
 * each tracker entry but a GitHub one that still sets `siblingRepos`. The
 * file's line is copied on the first boot that finds no setting and never
 * read again, so a line left in the file is named.
 */
const MOVED_CONFIG_KEYS = [
  "allowed.users",
  "allowed.accounts",
  "spend.maxGenerationsPerDay",
  "drafts.debounceSeconds",
  "generator.apiKeyEnv",
  "generator.effort",
  "generator.fullRegeneration",
  "generator.forceMultiCall",
  "generator.detailConcurrency",
  "generator.revisionNarrative",
  "generator.hugeSpanRatio",
  "generator.timeouts.hardMs",
  "generator.timeouts.inactivityMs",
  "generator.timeouts.killGraceMs",
  "triggerConditions",
  "linkFetch.mode",
  "linkFetch.hosts",
  "linkFetch.maxTotalChars",
  "contextSources.notion",
  "contextSources.jira",
  "trackers.notion",
  "trackers.jira",
  "trackers.github",
  "trackers.github.issuesRepo",
  "attachments.quotaFiles",
  "attachments.quotaMb",
  "attachments.quotaWindowMinutes",
  "attachments.mediaMaxMb",
  "retention.pullRequestDays",
  "retention.auditDays",
  "updateCheck.enabled",
] as const;
export type MovedConfigKey = (typeof MOVED_CONFIG_KEYS)[number];

const GITHUB_TRACKER_PATH = "trackers.github";
/** The one tracker line the file still holds: a GitHub entry that sets it is read for it. */
const SIBLING_REPOS_PATH = "trackers.github.siblingRepos";
const GITHUB_ISSUES_REPO_PATH = "trackers.github.issuesRepo";

/** The moved keys the file still sets, as the dotted paths `fileKeys` holds. */
export function listMovedConfigKeys(
  fileKeys: ReadonlySet<string>,
): readonly MovedConfigKey[] {
  // The entry is named whole unless it still sets `siblingRepos`, and then
  // only its `issuesRepo`.
  const keepsGitHubEntry = fileKeys.has(SIBLING_REPOS_PATH);
  const namedApart = keepsGitHubEntry
    ? GITHUB_TRACKER_PATH
    : GITHUB_ISSUES_REPO_PATH;
  return MOVED_CONFIG_KEYS.filter(
    (key) => key !== namedApart && fileKeys.has(key),
  );
}

/** The moved keys a Connection replaced, and what it holds in their place. */
const CONNECTION_HELD: Partial<Record<MovedConfigKey, string>> = {
  "generator.apiKeyEnv": "the provider's Connection holds its key",
  "contextSources.notion": "the Notion Connection holds its token",
  "contextSources.jira":
    "the Jira Connection holds its token, email and site, and Instance settings its link hosts",
};

/** The boot warning for a moved key the file still sets, the same in every process's log. */
export function describeLeftoverLine(key: MovedConfigKey): string {
  const held = CONNECTION_HELD[key];
  if (held !== undefined) {
    return `${key} is no longer read: ${held}, so a change to it changes nothing; remove it from mergebrief.config.yaml`;
  }
  return `${key} moved to Instance settings and the config file's line is no longer read, so a change to it changes nothing; remove the line from mergebrief.config.yaml`;
}

/** The variable that holds one credential; no name when the file's text is not shaped like one. */
export interface CredentialVariable {
  readonly name?: string;
}

/** Each credential's variable; a context source's are present only when the file lists that source. */
export interface CredentialVariables {
  readonly anthropicKey: CredentialVariable;
  readonly openaiKey: CredentialVariable;
  readonly openrouterKey: CredentialVariable;
  readonly notionToken?: CredentialVariable;
  readonly jiraToken?: CredentialVariable;
  readonly jiraEmail?: CredentialVariable;
}

type ContextSource = ContextSourcesConfig[number];
type NotionContextSource = Extract<
  ContextSource,
  { type: typeof ContextSourceTypes.NOTION }
>;
type JiraContextSource = Extract<
  ContextSource,
  { type: typeof ContextSourceTypes.JIRA }
>;

/** The context sources the file lists, one per type. */
export interface FoundContextSources {
  readonly notion?: NotionContextSource;
  readonly jira?: JiraContextSource;
}

const EXTENSION_KEY_PREFIX = "x-";
const ENTRY_NAME_FIELDS: readonly string[] = ["type", "kind"];
const MAX_KEY_DEPTH = 3;

/**
 * Read the whole file once, through both loaders, so every reader of it
 * refuses the same file. `source` is the resolved path the instance policy
 * came from; null reads the zero-config defaults.
 */
export function loadInstanceConfig(
  source: string | null,
): Result<LoadedInstanceConfig, ConfigError> {
  if (source === null) {
    return loadZeroConfig();
  }

  const root = readConfigRoot(source);
  if (!root.ok) {
    return root;
  }
  const policy = parseInstancePolicyRoot(root.value, source);
  if (!policy.ok) {
    return policy;
  }
  const config = parseGeneratorConfigRoot(root.value, source);
  if (!config.ok) {
    return config;
  }

  const fileKeys = listFileKeys(root.value);
  return {
    ok: true,
    value: { policy: policy.value, config: config.value, fileKeys },
  };
}

export function findContextSources(
  config: LoadedGeneratorConfig,
): FoundContextSources {
  let found: FoundContextSources = {};
  for (const source of config.contextSources) {
    found =
      source.type === ContextSourceTypes.NOTION
        ? { ...found, notion: source }
        : { ...found, jira: source };
  }
  return found;
}

/**
 * Name the variable behind each credential, never its value. `apiKeyEnv` is
 * any non-empty text to the generator schema, so a pasted key would pass it:
 * a name not shaped like a variable is withheld. `provider` is the one in
 * effect, which the Instance settings hold: the file's `apiKeyEnv` names a
 * key only while the file's block names that provider.
 */
export function resolveCredentialVariables(
  config: LoadedGeneratorConfig,
  provider: Provider,
): CredentialVariables {
  const sources = findContextSources(config);
  const nameProviderKey = (type: ProviderConnectionType): CredentialVariable =>
    toCredentialVariable(
      nameProviderKeyVariable(type, config.generator, provider),
    );
  const variables: CredentialVariables = {
    anthropicKey: nameProviderKey(ProviderConnectionTypes.ANTHROPIC),
    openaiKey: nameProviderKey(ProviderConnectionTypes.OPENAI),
    openrouterKey: nameProviderKey(ProviderConnectionTypes.OPENROUTER),
  };
  const notion =
    sources.notion === undefined
      ? {}
      : {
          notionToken: nameVariable(
            sources.notion.tokenEnv ?? DEFAULT_NOTION_TOKEN_ENV,
          ),
        };
  const jira =
    sources.jira === undefined
      ? {}
      : {
          jiraToken: nameVariable(
            sources.jira.tokenEnv ?? DEFAULT_JIRA_TOKEN_ENV,
          ),
          jiraEmail: nameVariable(
            sources.jira.emailEnv ?? DEFAULT_JIRA_EMAIL_ENV,
          ),
        };
  return { ...variables, ...notion, ...jira };
}

function toCredentialVariable(name: string | undefined): CredentialVariable {
  return name === undefined ? {} : { name };
}

function nameVariable(candidate: string): CredentialVariable {
  return ENV_VAR_NAME.test(candidate) ? { name: candidate } : {};
}

function loadZeroConfig(): Result<LoadedInstanceConfig, ConfigError> {
  const config = loadGeneratorConfig({});
  if (!config.ok) {
    return config;
  }
  const policy: LoadedInstancePolicy = {
    ...DEFAULT_INSTANCE_POLICY,
    source: null,
  };
  return {
    ok: true,
    value: { policy, config: config.value, fileKeys: new Set() },
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function readEntryName(entry: Record<string, unknown>): string | undefined {
  for (const field of ENTRY_NAME_FIELDS) {
    const name = entry[field];
    if (typeof name === "string") {
      return name;
    }
  }
  return undefined;
}

function collectKeys(
  value: unknown,
  path: string,
  depth: number,
  keys: Set<string>,
): void {
  keys.add(path);
  if (depth >= MAX_KEY_DEPTH) {
    return;
  }

  if (isRecord(value)) {
    for (const [key, child] of Object.entries(value)) {
      collectKeys(child, `${path}.${key}`, depth + 1, keys);
    }
    return;
  }
  if (!Array.isArray(value)) {
    return;
  }
  for (const entry of value) {
    const name = isRecord(entry) ? readEntryName(entry) : undefined;
    if (name !== undefined) {
      collectKeys(entry, `${path}.${name}`, depth + 1, keys);
    }
  }
}

function listFileKeys(root: ConfigRoot): ReadonlySet<string> {
  const keys = new Set<string>();
  for (const [key, value] of Object.entries(root ?? {})) {
    if (!key.startsWith(EXTENSION_KEY_PREFIX)) {
      collectKeys(value, key, 1, keys);
    }
  }
  return keys;
}
