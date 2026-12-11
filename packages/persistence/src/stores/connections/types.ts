import type { ConnectionState, ConnectionType } from "types/connections";
import type { Result, ValueOf } from "types/utils";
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
  /** `undefined` for a row no check has run on yet. */
  readonly lastCheckAt: Date | undefined;
  /** Why the row last turned `failing` or `rejected`; `undefined` once a check passes. */
  readonly lastCheckError: string | undefined;
}

/** The URL fallback token's row in use, with the GitHub account its last passing check found; `undefined` before one ran. */
export interface FallbackTokenRow extends SealedConnection {
  readonly ownerId: ReviewerId | undefined;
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
  /**
   * Set on the `github` token in use while no check has read whose it is: it
   * serves nobody until one does. The owner itself is never in a summary.
   */
  readonly awaitsOwner?: true | undefined;
}

export interface PendingConnectionInput {
  readonly type: ConnectionType;
  readonly host: string;
  readonly secret: string;
  readonly setBy: ReviewerId | undefined;
  readonly keyProvider: KeyProvider;
  readonly keyRef: string;
}

export interface PendingSave {
  readonly connection: ConnectionSummary;
  /** Whether the type held a secret in use at the save: the new one takes its place once its check passes. */
  readonly replacesLive: boolean;
}

export interface ConnectionRemoval {
  readonly retiredLive: boolean;
  readonly deletedUnused: number;
}

export const RecheckOutcomes = {
  QUEUED: "queued",
  NO_CONNECTION: "no-connection",
  TOO_SOON: "too-soon",
} as const;
export type RecheckOutcome = ValueOf<typeof RecheckOutcomes>;

export interface RecheckRequest {
  readonly outcome: RecheckOutcome;
  /** How long until a request is taken again; set only when it came too soon. */
  readonly retryAfterSeconds?: number | undefined;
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
  /** One row that holds a secret, for its check; `undefined` when the row is gone or holds none. */
  findSealed(id: ConnectionId): Promise<SealedConnection | undefined>;
  /** The `github` row whose token is in use, `active` only: a failing, pending or retired token serves nobody. */
  findFallbackToken(): Promise<FallbackTokenRow | undefined>;
  /**
   * Seal the secret into a new `pending` row in place of the type's older
   * pending and rejected ones, and queue its check in the same transaction.
   */
  savePending(
    input: PendingConnectionInput,
  ): Promise<Result<PendingSave, CryptoError>>;
  /**
   * A check passed: a `pending` row becomes `active` and the live row it
   * replaces `retired`, in one transaction; a live row is `active` again.
   * False for a row that is gone, `retired` or `rejected`. `ownerId`, the
   * account a `github` token's check read, is stored with it; absent keeps
   * the row's own.
   */
  activate(id: ConnectionId, ownerId?: ReviewerId): Promise<boolean>;
  /**
   * A check failed for good: a `pending` row becomes `rejected` and loses its
   * secret, a live row becomes `failing` and keeps it. The caller redacts the
   * error first. Answers the new state, or `undefined` for a row left alone.
   */
  reject(id: ConnectionId, error: string): Promise<ConnectionState | undefined>;
  /** Queue the type's live row's check again: nothing for a type with no live row, one checked under `CONNECTION_RECHECK_MIN_INTERVAL_MS` before `now`, or one whose earlier request still waits, runs or retries. */
  requestRecheck(type: ConnectionType, now: Date): Promise<RecheckRequest>;
  /** Retire the type's live row, kept sealed for the output secret guard, and delete its pending and rejected rows. */
  remove(type: ConnectionType): Promise<ConnectionRemoval>;
  /** Delete every `retired` row retired more than `ConnectionLimits.RETIRED_RETENTION_MS` before `now`; answers how many. */
  purgeRetired(now: Date): Promise<number>;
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
   * Mark a live row `failing` because this process cannot open its secret,
   * with a fixed reason. No check ran, so `last_check_at` stays as it was.
   * False when the row is no longer live.
   */
  markUnopenable(id: ConnectionId, error: string): Promise<boolean>;
  /**
   * Seal again, under the current key ref, every row sealed under another.
   * A row keeps its id. Fails only when the current key does not seal.
   */
  reseal(input: ResealInput): Promise<Result<ResealOutcome, CryptoError>>;
}

export const FallbackTokenRefusals = {
  /** The row is another type's: its secret is not opened. */
  NOT_THE_FALLBACK_TOKEN: "not-the-fallback-token",
} as const;

export type FallbackTokenRefusalCode = ValueOf<typeof FallbackTokenRefusals>;

export interface FallbackTokenRefusal {
  readonly code: FallbackTokenRefusalCode;
}

export const FallbackTokenOpenings = {
  OWNED: "owned",
  /** No token is in use, or it is another account's. */
  NOT_SERVED: "not-served",
  /** A token is in use, but no check has read whose it is yet. */
  OWNER_PENDING: "owner-pending",
  /** The token's account asked, and the settings key did not open it. */
  UNOPENABLE: "unopenable",
} as const;

export type FallbackTokenOpening =
  | {
      readonly kind: typeof FallbackTokenOpenings.OWNED;
      readonly token: string;
    }
  | { readonly kind: typeof FallbackTokenOpenings.NOT_SERVED }
  | { readonly kind: typeof FallbackTokenOpenings.OWNER_PENDING }
  | {
      readonly kind: typeof FallbackTokenOpenings.UNOPENABLE;
      /** The key the row is sealed under, which is safe to log. */
      readonly keyRef: string;
    };

export interface FallbackTokenDeps {
  readonly store: Pick<ConnectionStore, "findFallbackToken">;
  readonly keyProvider: KeyProvider;
}

export interface ConnectionRecheckDeps {
  readonly store: Pick<ConnectionStore, "requestRecheck">;
  /** Told of a request that failed; the request or job that asked carries on. */
  readonly onFailure: (error: unknown, type: ConnectionType) => void;
  readonly now?: () => Date;
}

/** Asks for the type's live Connection's check again, never throwing and never waited on. */
export type ConnectionRecheck = (type: ConnectionType) => void;
