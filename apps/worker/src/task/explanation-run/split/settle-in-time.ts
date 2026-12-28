import { setTimeout as sleep } from "node:timers/promises";
import { aborted } from "node:util";

interface SettleLimit {
  readonly signal: AbortSignal;
  /** In epoch milliseconds. */
  readonly until?: number | undefined;
}

/** What the work gives, or nothing once the signal aborts or `until` has passed. */
export async function settleInTime<Value>(
  work: Promise<Value>,
  { signal, until }: SettleLimit,
): Promise<Value | undefined> {
  const settled = new AbortController();
  const waits = [aborted(signal, settled).then(() => undefined)];
  if (until !== undefined) {
    const leftMs = Math.max(until - Date.now(), 0);
    const late = sleep(leftMs, undefined, { signal: settled.signal });
    waits.push(late.catch(() => undefined));
  }
  try {
    return await Promise.race([work, ...waits]);
  } finally {
    settled.abort();
  }
}
