import { TicketTrackers } from "types/trackers";
import type { Tracker } from "../types";
import { createGitHubRead } from "./read";
import { canonicalizeGitHubUrl, collectGitHubReferences } from "./references";

export const githubTracker: Tracker<typeof TicketTrackers.GITHUB> = {
  kind: TicketTrackers.GITHUB,
  collectReferences: collectGitHubReferences,
  canonicalizeUrl: canonicalizeGitHubUrl,
  createRead: createGitHubRead,
};

export { createGitHubRead, renderIssueHeader } from "./read";
export {
  GitHubTransports,
  createGhTransport,
  createInstallationTransport,
  readFailureForStatus,
  type GhExec,
  type GitHubTransport,
  type InstallationIssueApi,
  type IssueLocator,
  type IssueRecord,
} from "./transport";
