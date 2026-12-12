import { parseJiraCredential } from "persistence";
import { TrackerConnectionTypes, type ConnectionType } from "types/connections";

/**
 * The secret part of a Connection's opened text, as it is sent and as the
 * output secret guard scans for it. A Jira row holds its account email with
 * the token, and the email is no secret.
 */
export function readSecretPart(type: ConnectionType, opened: string): string {
  if (type !== TrackerConnectionTypes.JIRA) {
    return opened;
  }
  return parseJiraCredential(opened)?.token ?? opened;
}
