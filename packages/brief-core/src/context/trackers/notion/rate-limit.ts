import { setTimeout as sleep } from "node:timers/promises";
import type { ReadResult } from "../read-failure";
import type { ReadAheadBudget } from "./read-ahead-budget";
import type { NotionTransport } from "./transport";

export interface RateLimitWait {
  /** When the ticket's whole read ends, in epoch milliseconds. */
  readonly deadline: number;
  readonly signal: AbortSignal;
  readonly budget: ReadAheadBudget;
}

/** False when the read was aborted before the wait was over. */
async function waitUnlessAborted(
  waitMs: number,
  signal: AbortSignal,
): Promise<boolean> {
  try {
    await sleep(waitMs, undefined, { signal });
    return true;
  } catch {
    return false;
  }
}

/** Asks again after each wait Notion names, for as long as that wait ends inside the read's own time. */
async function askWithinDeadline<Value>(
  ask: () => Promise<ReadResult<Value>>,
  wait: RateLimitWait,
): Promise<ReadResult<Value>> {
  for (;;) {
    const answer = await ask();
    wait.budget.pauseAfter(answer);

    const waitMs = answer.ok ? undefined : answer.error.retryAfterMs;
    if (waitMs === undefined || Date.now() + waitMs >= wait.deadline) {
      return answer;
    }
    if (!(await waitUnlessAborted(waitMs, wait.signal))) {
      return answer;
    }
  }
}

/** Notion's transport for one ticket's read: a refusal that names a short enough wait is waited out. */
export function waitOutRateLimits(
  transport: NotionTransport,
  wait: RateLimitWait,
): NotionTransport {
  return {
    timeoutMs: transport.timeoutMs,
    readBotUser: (session) =>
      askWithinDeadline(() => transport.readBotUser(session), wait),
    getDatabase: (session, databaseId) =>
      askWithinDeadline(() => transport.getDatabase(session, databaseId), wait),
    getDataSource: (session, dataSourceId) =>
      askWithinDeadline(
        () => transport.getDataSource(session, dataSourceId),
        wait,
      ),
    queryByUniqueId: (session, dataSourceId, filter) =>
      askWithinDeadline(
        () => transport.queryByUniqueId(session, dataSourceId, filter),
        wait,
      ),
    getPage: (session, pageId) =>
      askWithinDeadline(() => transport.getPage(session, pageId), wait),
    listBlockChildren: (session, blockId, cursor) =>
      askWithinDeadline(
        () => transport.listBlockChildren(session, blockId, cursor),
        wait,
      ),
  };
}
