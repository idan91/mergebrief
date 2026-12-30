import type { GrantRowId } from "persistence";
import type { RunningRenewals } from "../types";

/** With the row lock's own two seconds, as long as GitHub gets to answer. */
const MAX_WAIT_MS = 8_000;

/** ONE instance per app: requests of one process meet in it. */
export function createRunningRenewals(): RunningRenewals {
  const endByGrant = new Map<GrantRowId, Promise<void>>();

  return {
    start(grantId) {
      const { promise, resolve } = Promise.withResolvers<void>();
      endByGrant.set(grantId, promise);
      return () => {
        // The lock is free before this runs, so the next renewal may be in.
        if (endByGrant.get(grantId) === promise) {
          endByGrant.delete(grantId);
        }
        resolve();
      };
    },

    async waitForEnd(grantId) {
      const end = endByGrant.get(grantId);
      if (end === undefined) {
        return false;
      }

      const { promise: timedOut, resolve } = Promise.withResolvers<false>();
      const timer = setTimeout(() => {
        resolve(false);
      }, MAX_WAIT_MS);
      try {
        return await Promise.race([end.then(() => true), timedOut]);
      } finally {
        clearTimeout(timer);
      }
    },
  };
}
