import type { OpenPullsCacheLimits } from "../open-pulls-cache";

/** The Inbox's whole live ceiling: the due rows read first, the open lists get what is left. */
export const INBOX_LIVE_BUDGET_MS = 2_500;
/** Open lists read at once; the rest queue behind the first to finish. */
export const INBOX_STACKS_CONCURRENCY = 3;
/**
 * One entry per (session, repo). A list the cache drops inside its window is
 * read from GitHub again on the viewer's next page, so the count leaves room
 * for 400 viewers with a full page of 25 repositories; the bytes are the bound
 * for long lists.
 */
export const INBOX_OPEN_PULLS_CACHE_LIMITS = {
  maxEntries: 10_000,
  maxBytes: 128 * 1024 * 1024,
} as const satisfies OpenPullsCacheLimits;
/** Per-session open-PR list TTL for Inbox stacks: a row's stack line tolerates a minute stale. */
export const INBOX_OPEN_PULLS_CACHE_TTL_MS = 60 * 1000;
