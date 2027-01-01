import { createTtlCache } from "../../../../ttl-cache";
import {
  CONVERSATION_CACHE_MAX_ENTRIES,
  CONVERSATION_CACHE_TTL_MS,
} from "../consts";
import type { ConversationCache } from "../types";

/**
 * One count serves every pull request, so nothing per key outlives a read:
 * an eviction elsewhere costs a read in flight its cache entry, no more.
 */
export function createConversationCache(): ConversationCache {
  const bodies = createTtlCache<string>(CONVERSATION_CACHE_MAX_ENTRIES);
  let evictions = 0;

  return {
    get(key) {
      return bodies.get(key);
    },

    startRead(key) {
      const evictionsAtStart = evictions;
      const expiresAt = Date.now() + CONVERSATION_CACHE_TTL_MS;
      return (body) => {
        if (evictions === evictionsAtStart) {
          bodies.set(key, body, expiresAt);
        }
      };
    },

    evict(key) {
      evictions += 1;
      bodies.delete(key);
    },
  };
}
