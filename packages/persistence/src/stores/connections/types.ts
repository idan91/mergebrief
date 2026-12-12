import type { ConnectionState, ConnectionType } from "types/connections";
import type { Result } from "types/utils";
import type { CryptoError, KeyProvider } from "../../auth/crypto";
import type { ConnectionId, ReviewerId } from "../../types";

/** What a sealed secret is bound to besides its key ref: it opens in this row, for this type and host. */
export interface ConnectionSealBinding {
  readonly id: ConnectionId;
  readonly type: ConnectionType;
  /** Where the secret is sent. A changed host leaves the secret unopenable. */
  readonly host: string;
}

/** A row that holds a secret, with everything opening it needs. Only a process that opens secrets reads one. */
export interface SealedConnection extends ConnectionSealBinding {
  readonly state: ConnectionState;
  readonly keyRef: string;
  readonly sealedSecret: string;
}

/** A Connection as every reader but the opener sees it: nothing of the secret but its last four characters. */
export interface ConnectionSummary {
  readonly id: ConnectionId;
  readonly type: ConnectionType;
  readonly host: string;
  readonly state: ConnectionState;
  /** Empty for a secret too short to show four characters of. */
  readonly lastFour: string;
  /** The Operator who saved it; absent for a secret the instance sealed itself. */
  readonly setBy: ReviewerId | undefined;
  readonly setAt: Date;
  readonly lastCheckAt: Date | undefined;
  /** The provider's own words for why the last check failed. */
  readonly lastCheckError: string | undefined;
  readonly retiredAt: Date | undefined;
}

export interface PendingConnectionInput {
  readonly type: ConnectionType;
  readonly host: string;
  readonly secret: string;
  /** Absent for a secret the instance seals itself. */
  readonly setBy: ReviewerId | undefined;
  readonly keyProvider: KeyProvider;
  /** Names the key the secret is sealed under. */
  readonly keyRef: string;
}

/** A secret the instance read itself, such as a key its environment held before Connections. */
export type FirstActiveConnectionInput = Omit<PendingConnectionInput, "setBy">;

export interface ResealInput {
  readonly keyProvider: KeyProvider;
  /** The key every row is sealed under afterwards. */
  readonly keyRef: string;
}

/** A row named without anything of its secret. */
export interface ConnectionRef {
  readonly id: ConnectionId;
  readonly type: ConnectionType;
}

export interface ResealOutcome {
  /** How many rows now sit under the current key ref. */
  readonly resealed: number;
  /** Rows whose old key did not open them. They are left as they were. */
  readonly unopenable: readonly ConnectionRef[];
}

export interface ConnectionStore {
  /** Every row, by type then save time. The only read a process that opens no secret uses. */
  list(): Promise<ConnectionSummary[]>;
  /** Every row that holds a secret, for the process that opens them. */
  listSealed(): Promise<SealedConnection[]>;
  /**
   * Seal the secret into a new `pending` row, replacing the type's older
   * pending and rejected rows. A key failure stores nothing.
   */
  savePending(
    input: PendingConnectionInput,
  ): Promise<Result<ConnectionSummary, CryptoError>>;
  /**
   * Seal a secret the instance read itself into the type's live `active` row,
   * saved by nobody. Stores nothing and answers `undefined` when the type
   * already holds a live or a retired row: a secret an Operator saved or
   * removed is never replaced by one the instance found.
   */
  saveFirstActive(
    input: FirstActiveConnectionInput,
  ): Promise<Result<ConnectionSummary | undefined, CryptoError>>;
  /**
   * Mark a live row `failing` with the provider's refusal, cut to
   * `CONNECTION_CHECK_ERROR_MAX_LENGTH`. The caller redacts the text first.
   * False when the row is no longer live.
   */
  markFailing(id: ConnectionId, error: string): Promise<boolean>;
  /**
   * Seal again, under the current key ref, every row sealed under another.
   * A row keeps its id. Fails only when the current key does not seal.
   */
  reseal(input: ResealInput): Promise<Result<ResealOutcome, CryptoError>>;
}
