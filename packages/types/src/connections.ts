import type { ValueOf } from "./utils";

/**
 * The Connections a model provider's key lives in. A type is the provider
 * id, as the `generator` setting writes it.
 */
export const ProviderConnectionTypes = {
  ANTHROPIC: "anthropic",
  OPENAI: "openai",
  OPENROUTER: "openrouter",
} as const;
export type ProviderConnectionType = ValueOf<typeof ProviderConnectionTypes>;

/** The Connections a ticket tracker's credential lives in. */
export const TrackerConnectionTypes = {
  NOTION: "notion",
  JIRA: "jira",
} as const;
export type TrackerConnectionType = ValueOf<typeof TrackerConnectionTypes>;

/** What a Connection holds a secret for: a model provider, a ticket tracker, or GitHub's URL fallback token. */
export const ConnectionTypes = {
  ...ProviderConnectionTypes,
  ...TrackerConnectionTypes,
  /** The GitHub token a URL pull request's reads fall back to, serving the one account that owns it. */
  GITHUB: "github",
} as const;
export type ConnectionType = ValueOf<typeof ConnectionTypes>;

/** One DNS label: letters, digits and inner hyphens, at most 63 characters. `PATTERN` is a pattern's source, matched without regard to case. */
export const DnsLabelRules = {
  PATTERN: "[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?",
} as const;

/** A Jira Cloud site is one DNS label before `CLOUD_DOMAIN`, such as `acme.atlassian.net`. */
export const JiraSiteRules = {
  CLOUD_DOMAIN: "atlassian.net",
} as const;

/** The hosts besides its site whose issue links count as a Jira site's: a custom domain or two covers one, and the cap bounds the link scan. */
export const JiraLinkHostLimits = {
  MAX_HOSTS: 4,
} as const;

/** Where one saved secret stands. A type holds one pending, one live and one rejected row at most. */
export const ConnectionStates = {
  /** Saved and waiting for its check; nothing uses it yet. */
  PENDING: "pending",
  /** The secret in use: its last check passed. */
  ACTIVE: "active",
  /** The secret in use, which the provider has since refused. */
  FAILING: "failing",
  /** Replaced or removed; kept sealed so the output secret guard still knows it. */
  RETIRED: "retired",
  /** Its first check failed: the secret is deleted and the row keeps the provider's error. */
  REJECTED: "rejected",
} as const;
export type ConnectionState = ValueOf<typeof ConnectionStates>;

/** How long a replaced or removed secret stays sealed, so the output secret guard still knows it; the hourly purge may add an hour. */
export const ConnectionLimits = {
  RETIRED_RETENTION_MS: 24 * 60 * 60 * 1000,
} as const;

/** Where a provider says a model stands. A retired model can no longer be called and is never stored. */
export const ModelLifecycles = {
  ACTIVE: "active",
  DEPRECATED: "deprecated",
  RETIRED: "retired",
} as const;
export type ModelLifecycle = ValueOf<typeof ModelLifecycles>;
