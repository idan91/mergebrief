import type { RenewalOutcome, SharedRenewals, ViewerPrincipal } from "../types";

/** One session replacing one sealed token; no other sign-in has this pair. */
function buildRenewalKey(session: ViewerPrincipal): string {
  return `${session.sessionTokenHash}:${session.ghTokenCiphertext}`;
}

/** ONE instance per app: a page's parallel requests meet in it. */
export function createSharedRenewals(): SharedRenewals {
  const running = new Map<string, Promise<RenewalOutcome>>();

  return {
    join(session, renew) {
      const key = buildRenewalKey(session);
      const joined = running.get(key);
      if (joined !== undefined) {
        // A lost database connection fails its own request, not the page.
        return joined.catch(() => renew());
      }

      const started = renew().finally(() => {
        running.delete(key);
      });
      running.set(key, started);
      return started;
    },
  };
}
