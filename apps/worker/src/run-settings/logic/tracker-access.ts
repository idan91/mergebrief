import type { ContextSourcesConfig } from "generators";
import { readJiraSite } from "generators/tracker-connections";
import { parseJiraCredential } from "persistence";
import { TrackerConnectionTypes } from "types/connections";
import type { Mutable } from "types/utils";
import type { OpenedConnection } from "../../connections";
import type { TrackerAccess } from "../types";
import { findLiveConnection } from "../utils";

/**
 * What a reading's ticket reads may use: an entry and a credential for each
 * tracker whose Connection is live and opened. A tracker with none is no
 * entry at all, so its references stay text.
 */
export function buildTrackerAccess(
  opened: readonly OpenedConnection[],
  jiraLinkHosts: readonly string[],
): TrackerAccess {
  const contextSources: Mutable<ContextSourcesConfig> = [];
  const credentials: Mutable<TrackerAccess["credentials"]> = {};

  const notion = findLiveConnection(TrackerConnectionTypes.NOTION, opened);
  if (notion !== undefined) {
    contextSources.push({ type: "notion" });
    credentials.notion = { token: notion.secret };
  }

  const jira = findLiveConnection(TrackerConnectionTypes.JIRA, opened);
  const site = jira === undefined ? undefined : readJiraSite(jira.host);
  const account =
    jira === undefined ? undefined : parseJiraCredential(jira.secret);
  if (site !== undefined && account !== undefined) {
    contextSources.push({
      type: "jira",
      site,
      linkHosts: [...jiraLinkHosts],
    });
    credentials.jira = { email: account.email, token: account.token };
  }

  return { contextSources, credentials };
}
