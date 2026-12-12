import type { ConnectionRemoval, ConnectionStore } from "persistence";
import type { ConnectionType } from "types/connections";
import type { Result } from "types/utils";
import {
  RemoveConnectionFailures,
  type RemoveConnectionFailure,
} from "./types";

/**
 * Remove a type's Connection: the secret in use is retired, kept sealed for
 * the worker's output guard until it is purged, and a secret still waiting
 * for its check or refused by it is deleted.
 */
export async function removeConnection(
  store: Pick<ConnectionStore, "remove">,
  type: ConnectionType,
): Promise<Result<ConnectionRemoval, RemoveConnectionFailure>> {
  const removal = await store.remove(type);
  const removedNothing = !removal.retiredLive && removal.deletedUnused === 0;
  if (removedNothing) {
    return { ok: false, error: RemoveConnectionFailures.NOTHING_TO_REMOVE };
  }
  return { ok: true, value: removal };
}
