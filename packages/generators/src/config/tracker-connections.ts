// What ties Notion and Jira to their Connections: the origin each one's
// secret is sealed for and sent to, and the Jira site's link hosts as an
// Instance setting. A Jira origin is built only from a site the file's own
// check passes, so no free text ever names the host a token goes to.
import {
  InstanceConfigKeys,
  type InstanceConfigKey,
} from "types/instance-config";
import type { Result } from "types/utils";
import {
  ContextSourceTypes,
  JIRA_SITE,
  LinkHostListSchema,
  type ContextSourcesConfig,
} from "./context-sources";

/** Where a Notion Connection's token is sent. */
export const NOTION_API_ORIGIN = "https://api.notion.com";

const HTTPS = "https:";
const LINK_HOSTS_KEY = InstanceConfigKeys.JIRA_LINK_HOSTS;

/**
 * The origin a Jira Connection is sealed for, from a site such as
 * `acme.atlassian.net`: one label before the domain, nothing more. Any other
 * text builds no origin.
 */
export function buildJiraSiteOrigin(site: string): string | undefined {
  if (!JIRA_SITE.test(site)) {
    return undefined;
  }
  return `${HTTPS}//${site.toLowerCase()}`;
}

/** The site a Jira Connection's origin names; none for an origin `buildJiraSiteOrigin` never builds. */
export function readJiraSite(origin: string): string | undefined {
  const url = URL.parse(origin);
  if (url === null) {
    return undefined;
  }
  const site = url.hostname;
  return buildJiraSiteOrigin(site) === origin ? site : undefined;
}

/**
 * The one check of a Jira link hosts list, the file's own: bare host names,
 * none on atlassian.net, none twice, at most `JiraLinkHostLimits.MAX_HOSTS`.
 * A refusal names each refused position, never a host.
 */
export function checkJiraLinkHosts(
  hosts: unknown,
): Result<readonly string[], readonly string[]> {
  const parsed = LinkHostListSchema.safeParse(hosts);
  if (parsed.success) {
    return { ok: true, value: parsed.data };
  }
  return {
    ok: false,
    error: parsed.error.issues.map((issue) => issue.path.join(".")),
  };
}

export interface StoredJiraLinkHosts {
  readonly hosts: readonly string[];
  /** The stored value does not pass the file's check, so it reads as none; the reader logs the key, never the value. */
  readonly unreadable: boolean;
}

/** The Jira site's link hosts as an Instance setting: none where no row is stored. */
export function readStoredJiraLinkHosts(
  settings: ReadonlyMap<string, unknown>,
): StoredJiraLinkHosts {
  if (!settings.has(LINK_HOSTS_KEY)) {
    return { hosts: [], unreadable: false };
  }
  const parsed = LinkHostListSchema.safeParse(settings.get(LINK_HOSTS_KEY));
  return parsed.success
    ? { hosts: parsed.data, unreadable: false }
    : { hosts: [], unreadable: true };
}

/** What the first boot copies: the file's Jira entry's link hosts, none included. */
export function listJiraLinkHostSeeds(
  contextSources: ContextSourcesConfig,
): readonly (readonly [key: InstanceConfigKey, value: readonly string[]])[] {
  const jira = contextSources.find(
    (source) => source.type === ContextSourceTypes.JIRA,
  );
  const hosts = jira?.type === ContextSourceTypes.JIRA ? jira.linkHosts : [];
  return [[LINK_HOSTS_KEY, hosts ?? []]];
}
