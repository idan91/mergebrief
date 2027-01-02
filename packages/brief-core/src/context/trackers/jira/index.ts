import { TicketTrackers } from "types/trackers";
import type { Tracker } from "../types";
import { createJiraRead } from "./read";
import { canonicalizeJiraUrl, collectJiraReferences } from "./references";

export const jiraTracker: Tracker<typeof TicketTrackers.JIRA> = {
  kind: TicketTrackers.JIRA,
  collectReferences: collectJiraReferences,
  canonicalizeUrl: canonicalizeJiraUrl,
  createRead: createJiraRead,
};

export { createJiraRead, resolveJiraAccount } from "./read";
export { findJiraSite } from "./references";
export {
  JiraCloudIdFailureReasons,
  JiraScopeChecks,
  JiraTransports,
  type JiraScopeCheck,
  type JiraTransport,
} from "./transport";
