import type { ConnectionRemoval, ConnectionStore } from "persistence";
import type { ProviderConnectionType } from "types/connections";
import type { Result, ValueOf } from "types/utils";

export const RemoveConnectionFailures = {
  /** The type holds no secret in use, waiting or refused. */
  NOTHING_TO_REMOVE: "nothing-to-remove",
} as const;
export type RemoveConnectionFailure = ValueOf<typeof RemoveConnectionFailures>;

/**
 * Remove a type's Connection: the secret in use is retired, kept sealed for
 * the worker's output guard until it is purged, and a secret still waiting
 * for its check or refused by it is deleted.
 */
export async function removeConnection(
  store: Pick<ConnectionStore, "remove">,
  type: ProviderConnectionType,
): Promise<Result<ConnectionRemoval, RemoveConnectionFailure>> {
  const removal = await store.remove(type);
  const removedNothing = !removal.retiredLive && removal.deletedUnused === 0;
  if (removedNothing) {
    return { ok: false, error: RemoveConnectionFailures.NOTHING_TO_REMOVE };
  }
  return { ok: true, value: removal };
}
