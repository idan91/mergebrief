import type { ValueOf } from "./utils";

/** Which tracker a ticket lives in; the vocabulary the instance config and the brief both read. */
export const TicketTrackers = {
  GITHUB: "github",
  NOTION: "notion",
  JIRA: "jira",
} as const;
export type TicketTracker = ValueOf<typeof TicketTrackers>;

/**
 * What one tracker entry may hold, the same for the config file, a repo's
 * `settings.yaml` and a save on the page, so the page refuses what the
 * server would.
 */
export const TrackerEntryRules = {
  /** A short identifier word. */
  KEY_PREFIX_PATTERN: /^[A-Za-z][A-Za-z0-9_]{0,19}$/,
  /** Jira's own project key rule: a letter, then letters or digits, 2 to 255 in all. */
  JIRA_PROJECT_KEY_PATTERN: /^[A-Za-z][A-Za-z0-9]{1,254}$/,
  /** The most projects one Jira entry lists; the keys share one scan per location. */
  MAX_JIRA_PROJECT_KEYS: 50,
  /** Notion hands out ids bare (URL) or dashed (the "Copy data source ID" button). */
  NOTION_ID_PATTERN:
    /^(?:[0-9a-f]{32}|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i,
  /** `.` and `..` are never an owner or repo: either would rewrite the API route. */
  OWNER_REPO_PATTERN: /^(?!\.\.?\/)[A-Za-z0-9_.-]+\/(?!\.\.?$)[A-Za-z0-9_.-]+$/,
  /** A deployment rarely spans more boards than this; the cap bounds the scan per location. */
  MAX_TRACKERS: 8,
} as const;
