import type {
  HeldOpenPullsLimits,
  LargeDiffCacheLimits,
  SpanDiffCacheLimits,
} from "./types";

const MEBIBYTE = 1024 * 1024;
const MINUTE_MS = 60 * 1000;
/** A span between two full SHAs cannot change at GitHub; access is still
 * checked on every request, so only the bytes live longer. */
const SHA_PINNED_TTL_MS = 30 * MINUTE_MS;
/** Keys are never reused, so count and bytes both bound it; a span naming a
 * branch is live, so its short TTL only debounces. */
export const SPAN_DIFF_CACHE_LIMITS = {
  maxEntryBytes: 1_000_000,
  maxBytes: 128 * MEBIBYTE,
  maxEntries: 2_000,
  ttlMs: MINUTE_MS,
  shaPinnedTtlMs: SHA_PINNED_TTL_MS,
} as const satisfies SpanDiffCacheLimits;
/** Holds only spans pinned to two commit SHAs, whose diff never changes. */
export const LARGE_DIFF_CACHE_LIMITS = {
  maxEntryBytes: 64 * MEBIBYTE,
  maxBytes: 256 * MEBIBYTE,
  maxEntries: 256,
  maxEntriesPerViewer: 4,
  shaPinnedTtlMs: SHA_PINNED_TTL_MS,
} as const satisfies LargeDiffCacheLimits;
/** Attempts on a span diff stop here, inside the web tier's 30 s upstream budget. */
export const DIFF_FETCH_DEADLINE_MS = 25_000;
/** Fetch cap, and the never-cache threshold: a blob past it is refused rather
 * than served uncached, which would re-fetch the whole file per hunk edge. */
export const FILE_BLOB_MAX_BYTES = 1_000_000;
export const FILE_BLOB_CACHE_TTL_MS = 60 * 1000;
/** A count, not a byte bound. Entries are split lines, one V8 string each, so
 * a 1 MB file of short lines resides well above 1 MB; 64 x
 * `FILE_BLOB_MAX_BYTES` is the SOURCE bytes a reader can pin, and heap runs
 * some multiple of that. Sized to hold every file of a large review while
 * sweeping only on write. */
export const FILE_BLOB_CACHE_MAX_ENTRIES = 64;
/** One entry per (session, repo); a viewer rarely has more than a few repos open. */
export const OPEN_PULLS_CACHE_MAX_ENTRIES = 200;
/** The web stack chip polls every 30s on top of this, so a stack change shows within ~40s. */
export const PR_STACK_OPEN_PULLS_CACHE_TTL_MS = 10 * 1000;
/** Held past the web tier's slowest poll, five minutes apart in an outage, so
 * the next poll can still ask GitHub only what changed. */
export const HELD_OPEN_PULLS_LIMITS = {
  maxBytes: 64 * MEBIBYTE,
  maxEntries: 1_000,
  ttlMs: 10 * MINUTE_MS,
} as const satisfies HeldOpenPullsLimits;
