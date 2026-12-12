import type {
  ConnectionStore,
  CryptoError,
  KeyProvider,
  PendingSave,
  ReviewerId,
} from "persistence";
import type { ConnectionType } from "types/connections";
import type { Result } from "types/utils";
import type { SaveTarget } from "./logic/save-target";

export interface SaveConnectionDeps {
  readonly store: Pick<ConnectionStore, "savePending">;
  /** Seals only: this process never opens a Connection's secret. */
  readonly keyProvider: KeyProvider;
  /** Names the key the secret is sealed under. */
  readonly keyRef: string;
}

export interface SaveConnectionInput {
  readonly type: ConnectionType;
  /** Checked by the caller, its host decided with it. */
  readonly target: SaveTarget;
  readonly setBy: ReviewerId;
}

/**
 * Seal the secret as the type's `pending` row, for the host it is sent to,
 * and queue its check. The worker opens it, checks it with the service and
 * only then puts it in use; a key failure stores and queues nothing.
 */
export function saveConnection(
  deps: SaveConnectionDeps,
  input: SaveConnectionInput,
): Promise<Result<PendingSave, CryptoError>> {
  return deps.store.savePending({
    type: input.type,
    host: input.target.host,
    secret: input.target.secret,
    setBy: input.setBy,
    keyProvider: deps.keyProvider,
    keyRef: deps.keyRef,
  });
}
