import { createHeldOpenPulls, type HeldOpenPulls } from "github";
import { createTtlCache } from "../../../../ttl-cache";
import type { HeldOpenPullsLimits, HeldOpenPullsStore } from "../types";
import { measureHeldBytes } from "./held-bytes";

/** Measured on a 2,000-pull list: one mapped pull request less its own text. */
const PULL_OVERHEAD_BYTES = 350;

export function measureHeldOpenPulls(held: HeldOpenPulls): number {
  let bytes = 0;
  for (const page of held.pages) {
    for (const { title, headRef, baseRef } of page.open) {
      const text = `${title}${headRef}${baseRef}`;
      bytes += PULL_OVERHEAD_BYTES + measureHeldBytes(text);
    }
  }
  return bytes;
}

/**
 * A list the store has no room for is read in full on its next poll. Once a
 * tag proved false every viewer's list is, for the life of the process.
 */
export function createHeldOpenPullsStore(
  limits: HeldOpenPullsLimits,
): HeldOpenPullsStore {
  const cache = createTtlCache<HeldOpenPulls>(limits.maxEntries, {
    maxBytes: limits.maxBytes,
    measureBytes: measureHeldOpenPulls,
  });
  let areTagsTrusted = true;
  return {
    take(key, now) {
      if (!areTagsTrusted) {
        return undefined;
      }
      return cache.get(key, now) ?? createHeldOpenPulls();
    },
    keep(key, held, now, log) {
      if (held.hasFalseTag && areTagsTrusted) {
        areTagsTrusted = false;
        log.warn("github tagged two different lists alike, tags are ignored");
      }
      cache.set(key, held, now + limits.ttlMs, now);
    },
  };
}
