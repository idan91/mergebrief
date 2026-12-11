// The origin a Connection's secret opens under and is sent to. A provider's
// is the one in effect now, never the row's column, so a key saved for
// another host is not sent to this one. GitHub's and Notion's are fixed.
// Jira's is the site the row was sealed for, and only while it names a Jira
// Cloud site.
import type { GeneratorConfig } from "generators";
import {
  isProviderConnectionType,
  resolveConnectionHost,
} from "generators/generator-settings";
import {
  buildJiraSiteOrigin,
  NOTION_API_ORIGIN,
  readJiraSite,
} from "generators/tracker-connections";
import { GITHUB_API_ORIGIN } from "github";
import {
  ConnectionTypes,
  TrackerConnectionTypes,
  type ConnectionType,
} from "types/connections";

/** Where the row's secret may open; none for a Jira row whose origin names no site. */
export function resolveOpenHost(
  row: { readonly type: ConnectionType; readonly host: string },
  fileGenerator: GeneratorConfig,
): string | undefined {
  if (isProviderConnectionType(row.type)) {
    return resolveConnectionHost(row.type, fileGenerator);
  }
  if (row.type === ConnectionTypes.GITHUB) {
    return GITHUB_API_ORIGIN;
  }
  if (row.type === TrackerConnectionTypes.NOTION) {
    return NOTION_API_ORIGIN;
  }
  const site = readJiraSite(row.host);
  return site === undefined ? undefined : buildJiraSiteOrigin(site);
}
