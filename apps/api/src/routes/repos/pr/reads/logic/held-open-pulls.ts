import type { HeldOpenPulls } from "github";
import { createTtlCache, type TtlCache } from "../../../../ttl-cache";
import type { HeldOpenPullsLimits } from "../types";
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

/** A list the cache has no room for is read in full on its next poll. */
export function createHeldOpenPullsCache(
  limits: Pick<HeldOpenPullsLimits, "maxBytes" | "maxEntries">,
): TtlCache<HeldOpenPulls> {
  return createTtlCache<HeldOpenPulls>(limits.maxEntries, {
    maxBytes: limits.maxBytes,
    measureBytes: measureHeldOpenPulls,
  });
}
