// What a tracker's check concludes from the cheapest authenticated read its
// API offers. Every refusal keeps a fixed text, never the API's answer, which
// could echo the credential back.
import {
  JiraCloudIdFailureReasons,
  JiraScopeChecks,
  TicketUnreadReasons,
  type JiraTransport,
  type NotionTransport,
} from "brief-core";
import type { JiraCredential } from "persistence";
import { CheckOutcomeKinds, type CheckOutcome } from "../types";

/** Notion's answers that refuse the token for good: no retry clears them. */
const NOTION_REFUSALS: ReadonlySet<string> = new Set([
  TicketUnreadReasons.NO_CREDENTIAL,
  TicketUnreadReasons.NOT_FOUND,
]);

/** Proves a Notion token by reading the integration's own bot user. */
export async function checkNotionToken(
  transport: NotionTransport,
  token: string,
): Promise<CheckOutcome> {
  const signal = AbortSignal.timeout(transport.timeoutMs);
  const answer = await transport.readBotUser({ token, signal });
  if (answer.ok) {
    return { kind: CheckOutcomeKinds.PASS };
  }
  if (NOTION_REFUSALS.has(answer.error.reason)) {
    return {
      kind: CheckOutcomeKinds.REJECT,
      error:
        "Notion refused the token: it is not an integration's token, or Notion revoked it",
    };
  }
  return { kind: CheckOutcomeKinds.RETRY };
}

/**
 * Proves a Jira account on its site: the site's cloud id, asked with no
 * credential, then the caller's own profile. A token that can do more than
 * read issues still passes, with a warning.
 */
export async function checkJiraAccount(
  transport: JiraTransport,
  site: string,
  credential: JiraCredential,
): Promise<CheckOutcome> {
  const signal = AbortSignal.timeout(transport.timeoutMs);
  const cloudId = await transport.readCloudId(site, signal);
  if (!cloudId.ok) {
    if (cloudId.error.reason === JiraCloudIdFailureReasons.NO_SUCH_SITE) {
      return {
        kind: CheckOutcomeKinds.REJECT,
        error: `no Jira site answers at ${site}: save the Connection with the site's name`,
      };
    }
    return { kind: CheckOutcomeKinds.RETRY };
  }

  const scope = await transport.checkTokenScope({
    site,
    email: credential.email,
    token: credential.token,
    signal,
  });
  if (scope === JiraScopeChecks.SCOPE_LIMITED) {
    return { kind: CheckOutcomeKinds.PASS };
  }
  if (scope === JiraScopeChecks.BROADER) {
    return {
      kind: CheckOutcomeKinds.PASS,
      warning:
        "the Jira API token can do more than read issues: replace it with an API token with scopes that holds read:jira-work only",
    };
  }
  if (scope === JiraScopeChecks.REFUSED) {
    return {
      kind: CheckOutcomeKinds.REJECT,
      error:
        "Jira refused the account email and API token: they do not match, or the token is expired or revoked",
    };
  }
  return { kind: CheckOutcomeKinds.RETRY };
}
