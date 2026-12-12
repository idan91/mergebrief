import type { ValueOf } from "./utils";

/** Every Instance config key the Operator's Instance tab lists, one row each. */
export const InstanceConfigKeys = {
  DAILY_CAP: "daily-cap",
  UPDATE_CHECK: "update-check",
  UPDATE_CHECK_URL: "update-check-url",
  OPERATORS: "operators",
  ALLOWED_USERS: "allowed-users",
  ALLOWED_ACCOUNTS: "allowed-accounts",
  SETTINGS_PASSPHRASE: "settings-passphrase",
  PROVIDER: "provider",
  MODEL: "model",
  EFFORT: "effort",
  FULL_REGENERATION: "full-regeneration",
  BASE_URL: "base-url",
  COMMAND: "command",
  PROVIDER_ROUTING: "provider-routing",
  REFERER: "referer",
  TITLE: "title",
  HARD_TIMEOUT: "hard-timeout",
  INACTIVITY_TIMEOUT: "inactivity-timeout",
  KILL_GRACE: "kill-grace",
  DETAIL_CONCURRENCY: "detail-concurrency",
  HUGE_SPAN_RATIO: "huge-span-ratio",
  REVISION_NARRATIVE: "revision-narrative",
  FORCE_MULTI_CALL: "force-multi-call",
  TRIGGER_CONDITIONS: "trigger-conditions",
  DRAFT_DEBOUNCE: "draft-debounce",
  ANTHROPIC_KEY: "anthropic-key",
  OPENAI_KEY: "openai-key",
  OPENROUTER_KEY: "openrouter-key",
  NOTION_TOKEN: "notion-token",
  JIRA_TOKEN: "jira-token",
  JIRA_EMAIL: "jira-email",
  JIRA_SITE: "jira-site",
  JIRA_LINK_HOSTS: "jira-link-hosts",
  URL_FALLBACK_TOKEN: "url-fallback-token",
  TRACKERS: "trackers",
  SIBLING_REPOS: "sibling-repos",
  LINK_FETCH_MODE: "link-fetch-mode",
  LINK_FETCH_HOSTS: "link-fetch-hosts",
  LINK_FETCH_MAX_CHARS: "link-fetch-max-chars",
  ATTACHMENT_FILES: "attachment-files",
  ATTACHMENT_MEGABYTES: "attachment-megabytes",
  ATTACHMENT_WINDOW: "attachment-window",
  MEDIA_MAX_MEGABYTES: "media-max-megabytes",
  PULL_REQUEST_RETENTION: "pull-request-retention",
  AUDIT_RETENTION: "audit-retention",
  AUDIT_PRIVATE_WRITES: "audit-private-writes",
} as const;
export type InstanceConfigKey = ValueOf<typeof InstanceConfigKeys>;

/** Where a key's value in effect lives: the config file, the built-in default when the file leaves it out, the database for a key that moved to Instance settings, or the server's environment for a key only it sets and no page can change. */
export const KeyLocations = {
  FILE: "file",
  DEFAULT: "default",
  DATABASE: "database",
  ENVIRONMENT: "environment",
} as const;
export type KeyLocation = ValueOf<typeof KeyLocations>;

/** How a key's value is told: a literal as the file writes it, a list, the variable that holds a credential, or a value withheld because it could be one. */
export const ConfigValueTypes = {
  SCALAR: "scalar",
  LIST: "list",
  VARIABLE: "variable",
  WITHHELD: "withheld",
} as const;
export type ConfigValueType = ValueOf<typeof ConfigValueTypes>;
