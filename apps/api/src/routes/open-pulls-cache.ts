import type { OpenPullRequest } from "brief-core/pr-stack";
import type { RepoId } from "persistence";
import { createTtlCache, type TtlCache } from "./ttl-cache";

/** Heap one list and one pull request take besides text, rounded up from lists of 0 to 2,000. */
const LIST_OVERHEAD_BYTES = 500;
const PULL_OVERHEAD_BYTES = 250;
/** V8 holds a string at two bytes a character once one of them is past Latin-1. */
const MAX_BYTES_PER_CHARACTER = 2;

export interface OpenPullsCacheLimits {
  readonly maxEntries: number;
  readonly maxBytes: number;
}

/** Per-session open-PR list key: one list serves every PR of the repo. */
export function buildOpenPullsCacheKey(input: {
  readonly sessionTokenHash: string;
  readonly repoId: RepoId;
}): string {
  return `${input.sessionTokenHash}:${String(input.repoId)}`;
}

/** The most heap a list can take, so a cache bounded by it stays under its bytes. */
export function measureOpenPulls(open: readonly OpenPullRequest[]): number {
  let characters = 0;
  for (const { title, headRef, baseRef, headRepo, baseRepo } of open) {
    characters += title.length + headRef.length + baseRef.length;
    characters += headRepo.owner.length + headRepo.repo.length;
    characters += baseRepo.owner.length + baseRepo.repo.length;
  }
  const overhead = LIST_OVERHEAD_BYTES + open.length * PULL_OVERHEAD_BYTES;
  return overhead + characters * MAX_BYTES_PER_CHARACTER;
}

export function createOpenPullsCache(
  limits: OpenPullsCacheLimits,
): TtlCache<readonly OpenPullRequest[]> {
  return createTtlCache<readonly OpenPullRequest[]>(limits.maxEntries, {
    maxBytes: limits.maxBytes,
    measureBytes: measureOpenPulls,
  });
}
