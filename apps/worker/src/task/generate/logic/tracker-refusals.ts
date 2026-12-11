import {
  TicketUnreadReasons,
  type ContextReadFailure,
  type JiraTransport,
  type NotionTransport,
} from "brief-core";
import type { Result } from "types/utils";

/** Called once per read the vendor refused the token for. */
type OnRefused = () => void;

/** A read the vendor answered 401 or 403: the transports map only those to `no-credential`. */
function isTokenRefused<Value>(
  result: Result<Value, ContextReadFailure>,
): boolean {
  return (
    !result.ok && result.error.reason === TicketUnreadReasons.NO_CREDENTIAL
  );
}

function watchRead<Value, Failure extends ContextReadFailure>(
  read: Promise<Result<Value, Failure>>,
  onRefused: OnRefused,
): Promise<Result<Value, Failure>> {
  return read.then((result) => {
    if (isTokenRefused(result)) {
      onRefused();
    }
    return result;
  });
}

/** Notion's transport, calling `onRefused` for each read Notion refuses the token for; answers unchanged. */
export function reportNotionRefusals(
  transport: NotionTransport,
  onRefused: OnRefused,
): NotionTransport {
  return {
    timeoutMs: transport.timeoutMs,
    readBotUser: (session) =>
      watchRead(transport.readBotUser(session), onRefused),
    getDatabase: (session, databaseId) =>
      watchRead(transport.getDatabase(session, databaseId), onRefused),
    getDataSource: (session, dataSourceId) =>
      watchRead(transport.getDataSource(session, dataSourceId), onRefused),
    queryByUniqueId: (session, dataSourceId, filter) =>
      watchRead(
        transport.queryByUniqueId(session, dataSourceId, filter),
        onRefused,
      ),
    getPage: (session, pageId) =>
      watchRead(transport.getPage(session, pageId), onRefused),
    listBlockChildren: (session, blockId, cursor) =>
      watchRead(
        transport.listBlockChildren(session, blockId, cursor),
        onRefused,
      ),
  };
}

/** Jira's transport, calling `onRefused` for each issue read Jira refuses the account for; answers unchanged. */
export function reportJiraRefusals(
  transport: JiraTransport,
  onRefused: OnRefused,
): JiraTransport {
  return {
    timeoutMs: transport.timeoutMs,
    readIssue: (session, key) =>
      watchRead(transport.readIssue(session, key), onRefused),
    readCloudId: (site, signal) => transport.readCloudId(site, signal),
    checkTokenScope: (session) => transport.checkTokenScope(session),
  };
}
