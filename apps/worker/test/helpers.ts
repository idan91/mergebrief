import type { TrackerConfig } from "generators/trackers";

export const JIRA_SITE = "acme.atlassian.net";
export const JIRA_EMAIL = "dana@acme.example";
export const JIRA_TOKEN = "jira-api-token-0123456789";
export const JIRA_CLOUD_ID = "11111111-2222-3333-4444-555555555555";
/** A repository's Jira entry listing one project. */
export const JIRA_TRACKER: TrackerConfig = {
  kind: "jira",
  projectKeys: ["ACME"],
};
