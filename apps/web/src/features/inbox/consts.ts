/** The first segment of every Inbox query key; invalidating it re-reads the list. */
export const INBOX_QUERY_ROOT = "inbox";

/** Names the server run whose pages this browser has loaded Home's scripts for. */
export const LOADED_RUN_COOKIE = "mergebrief.loadedRun";

/** A pending or running row re-reads its status at the Brief page's cadence. */
export const ROW_POLL_MS = 4_000;

/**
 * The last row has landed by now: its delay and its fade are one slow beat
 * each. The arming attribute leaves after it.
 */
export const FIRST_LOAD_SETTLE_MS = 680;

/** Requests a bulk action keeps in flight at once. */
export const BULK_CONCURRENCY = 4;

/** The most rows a matching-wide action takes: eight pages read in turn, then the fan-out. */
export const MATCHING_CAP = 200;
