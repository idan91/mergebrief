import type { GeneratorConfig } from "generators/generator-config";
import { resolveConnectionHost } from "generators/generator-settings";
import type {
  ConnectionStore,
  CryptoError,
  KeyProvider,
  PendingSave,
  ReviewerId,
} from "persistence";
import type { ProviderConnectionType } from "types/connections";
import type { Result } from "types/utils";

export interface SaveConnectionDeps {
  readonly store: Pick<ConnectionStore, "savePending">;
  /** Seals only: this process never opens a Connection's secret. */
  readonly keyProvider: KeyProvider;
  /** Names the key the secret is sealed under. */
  readonly keyRef: string;
  /** The file's generator block, which names where a provider's key is sent. */
  readonly fileGenerator: GeneratorConfig;
}

export interface SaveConnectionInput {
  readonly type: ProviderConnectionType;
  /** Trimmed and checked by the caller. */
  readonly secret: string;
  readonly setBy: ReviewerId;
}

/**
 * Seal the secret as the type's `pending` row, for the host its key is sent
 * to, and queue its check. The worker opens it, checks it with the provider
 * and only then puts it in use; a key failure stores and queues nothing.
 */
export function saveConnection(
  deps: SaveConnectionDeps,
  input: SaveConnectionInput,
): Promise<Result<PendingSave, CryptoError>> {
  return deps.store.savePending({
    type: input.type,
    host: resolveConnectionHost(input.type, deps.fileGenerator),
    secret: input.secret,
    setBy: input.setBy,
    keyProvider: deps.keyProvider,
    keyRef: deps.keyRef,
  });
}
