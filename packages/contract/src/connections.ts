// The Connections an Operator sees: the secrets the Instance holds for
// outside services. A Connection is write-only: no response carries a
// secret, a sealed secret or the name of the key that sealed it.
import {
  DnsLabelRules,
  JiraSiteRules,
  type ConnectionState,
  type ConnectionType,
} from "types/connections";

export interface ConnectionView {
  /** The id of this saved secret; every save makes a new one. */
  readonly id: string;
  readonly type: ConnectionType;
  /** Where the Instance sends the secret. */
  readonly host: string;
  /** A Jira Connection's site: the one label before `.atlassian.net` its account is sealed for. */
  readonly site?: string;
  readonly state: ConnectionState;
  /** The secret's last four characters; empty for a secret too short to show them. */
  readonly lastFour: string;
  /** The GitHub user id of the Operator who saved it, in decimal. Absent for a secret the Instance stored itself. */
  readonly setBy?: string;
  /** ISO 8601. */
  readonly setAt: string;
  /** ISO 8601. Absent until the secret's first check. */
  readonly lastCheckAt?: string;
  /** The service's own words for why the last check failed. Absent when it passed or has not run. */
  readonly lastCheckError?: string;
  /** ISO 8601. Present only on a `retired` Connection. */
  readonly retiredAt?: string;
}

/** What `read-connections` answers: every saved secret's row, by type, then by when it was saved. */
export interface ConnectionsView {
  readonly connections: readonly ConnectionView[];
}

/** How long a secret `save-connection` takes may be, counted after trimming. */
export const ConnectionSecretBounds = {
  MIN_LENGTH: 16,
  MAX_LENGTH: 512,
} as const;

// A space, a tab, a line break or any other control character.
const WHITESPACE_OR_CONTROL = /[\s\p{Cc}]/u;

/**
 * `save-connection`: the secret, sent once. No response answers it back. A
 * Jira Connection also takes the account's email and the site, sealed with
 * the token, so a changed site is a new save; any other type takes neither.
 */
export interface SaveConnectionBody {
  readonly secret: string;
  readonly email?: string | undefined;
  /** The one label before `.atlassian.net`, such as `acme`. */
  readonly site?: string | undefined;
}

/**
 * The secret as it is stored: trimmed, or `undefined` for one the save
 * refuses with `connection-secret-invalid`. A key is one run of 16 to 512
 * characters; a space or a line break inside it is a paste gone wrong. The
 * page runs the same check before it sends.
 */
export function parseConnectionSecret(raw: string): string | undefined {
  const secret = raw.trim();
  const isLengthAllowed =
    secret.length >= ConnectionSecretBounds.MIN_LENGTH &&
    secret.length <= ConnectionSecretBounds.MAX_LENGTH;
  if (!isLengthAllowed || WHITESPACE_OR_CONTROL.test(secret)) {
    return undefined;
  }
  return secret;
}

const JIRA_SITE_LABEL = new RegExp(`^${DnsLabelRules.PATTERN}$`);
const HTTPS_PREFIX = "https://";
const JIRA_DOMAIN_SUFFIX = `.${JiraSiteRules.CLOUD_DOMAIN}`;

/**
 * A Jira site as it is stored: one DNS label, lowercased and trimmed, or
 * `undefined` for text the save refuses with `connection-site-invalid`. No
 * dot, scheme, port or path gets through, so the host a token is sent to is
 * always `<label>.atlassian.net`.
 */
export function parseJiraSiteLabel(raw: string): string | undefined {
  const label = raw.trim().toLowerCase();
  return JIRA_SITE_LABEL.test(label) ? label : undefined;
}

/** The label a Jira Connection's origin names; none for an origin no saved site builds. */
export function readJiraSiteLabel(host: string): string | undefined {
  if (!host.startsWith(HTTPS_PREFIX) || !host.endsWith(JIRA_DOMAIN_SUFFIX)) {
    return undefined;
  }
  const label = host.slice(HTTPS_PREFIX.length, -JIRA_DOMAIN_SUFFIX.length);
  return parseJiraSiteLabel(label) === label ? label : undefined;
}

/** The longest email a Jira save takes, counted after trimming. */
export const JiraEmailBounds = {
  MAX_LENGTH: 254,
} as const;

/**
 * The Jira account's email as it is stored: trimmed, or `undefined` for one
 * the save refuses with `connection-email-invalid`. It is only checked for
 * shape, one `@` with text on each side and no space; Jira proves the rest.
 */
export function parseJiraEmail(raw: string): string | undefined {
  const email = raw.trim();
  const parts = email.split("@");
  const isShaped = parts.length === 2 && parts.every((part) => part.length > 0);
  if (
    !isShaped ||
    email.length > JiraEmailBounds.MAX_LENGTH ||
    WHITESPACE_OR_CONTROL.test(email)
  ) {
    return undefined;
  }
  return email;
}

/** `set-jira-link-hosts`: the whole list, saved without the Jira token. */
export interface SetJiraLinkHostsBody {
  readonly hosts: readonly string[];
  readonly readRevision: string;
}

/** The answer to a link hosts save: the list as stored, lowercased. */
export interface JiraLinkHostsSavedResponse {
  readonly revision: string;
  readonly hosts: readonly string[];
}
