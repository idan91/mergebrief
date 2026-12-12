import { randomUUID } from "node:crypto";
import {
  ConnectionStates,
  type ConnectionState,
  type ConnectionType,
} from "types/connections";
import type { KeyProvider } from "../auth/crypto";
import { type AppDatabase, internal } from "../db/handle";
import { connection } from "../schema/connection";
import { sealConnectionSecret } from "../stores/connections/seal";
import type { ConnectionSummary } from "../stores/connections/types";
import { deriveLastFour } from "../stores/connections/utils";
import { isConnectionId, type ReviewerId } from "../types";

export interface SeedConnectionInput {
  readonly type: ConnectionType;
  readonly state: ConnectionState;
  readonly secret: string;
  readonly keyProvider: KeyProvider;
  readonly keyRef: string;
  /** Defaults to `<type>.test`. */
  readonly host?: string;
  readonly setBy?: ReviewerId;
  /** The account a `github` row's token acts as. */
  readonly ownerId?: ReviewerId | undefined;
  /** Defaults to now. */
  readonly setAt?: Date;
  readonly lastCheckAt?: Date;
  readonly lastCheckError?: string;
  /** Read only for a `retired` row, where it defaults to now. */
  readonly retiredAt?: Date;
}

/**
 * Insert a Connection in any state, its secret sealed as a save seals it. A
 * `rejected` row keeps no secret, as a failed check leaves one.
 */
export async function seedConnection(
  handle: AppDatabase,
  input: SeedConnectionInput,
): Promise<ConnectionSummary> {
  const id = randomUUID();
  if (!isConnectionId(id)) {
    throw new Error("randomUUID answered a value that is no UUID");
  }
  const host = input.host ?? `${input.type}.test`;
  const sealed = await sealConnectionSecret(
    input.keyProvider,
    input.keyRef,
    input.secret,
    { id, type: input.type, host },
  );
  if (!sealed.ok) {
    throw new Error(
      `seed connection could not seal the secret: ${sealed.error.code}`,
    );
  }

  const isRejected = input.state === ConnectionStates.REJECTED;
  const isRetired = input.state === ConnectionStates.RETIRED;
  const row = {
    id,
    type: input.type,
    host,
    state: input.state,
    lastFour: deriveLastFour(input.type, input.secret),
    setBy: input.setBy,
    setAt: input.setAt ?? new Date(),
    lastCheckAt: input.lastCheckAt,
    lastCheckError: input.lastCheckError,
    retiredAt: isRetired ? (input.retiredAt ?? new Date()) : undefined,
  };
  await internal(handle)
    .insert(connection)
    .values({
      ...row,
      sealedSecret: isRejected ? null : sealed.value,
      keyRef: input.keyRef,
      ownerId: input.ownerId,
    });
  return row;
}
