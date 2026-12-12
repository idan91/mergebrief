// Connections, instance-wide and never behind a scope: the secrets the
// instance holds for outside services, one row per saved secret. `list` is the
// read for every process that opens no secret and selects no sealed column.
import { randomUUID } from "node:crypto";
import { and, asc, eq, inArray, isNotNull, lt, ne, sql } from "drizzle-orm";
import {
  ConnectionLimits,
  ConnectionStates,
  ConnectionTypes,
  type ConnectionState,
  type ConnectionType,
} from "types/connections";
import type { Result } from "types/utils";
import type { CryptoError } from "../../auth/crypto";
import { type AppDatabase, type AppDrizzle, internal } from "../../db/handle";
import { connection } from "../../schema/connection";
import {
  isConnectionId,
  type ConnectionId,
  type ReviewerId,
} from "../../types";
import {
  addConnectionCheckJob,
  addConnectionRecheckJob,
  getConnectionRecheckJobKey,
  readQueueJob,
  type QueueJobState,
} from "../queue";
import { traceStore } from "../trace-store";
import {
  CONNECTION_CHECK_ERROR_MAX_LENGTH,
  LIVE_STATES,
  CONNECTION_CHECK_STALE_LOCK_MS,
  CONNECTION_RECHECK_MIN_INTERVAL_MS,
  MS_PER_SECOND,
} from "./consts";
import { openConnectionSecret, sealConnectionSecret } from "./seal";
import {
  RecheckOutcomes,
  type ConnectionRef,
  type ConnectionRemoval,
  type ConnectionStore,
  type ConnectionSummary,
  type RecheckRequest,
  type ResealInput,
  type SealedConnection,
} from "./types";
import { deriveLastFour, lockTypeSaves, writeSealed } from "./utils";

/** Every column a summary reads. No sealed column and no key ref is among them. */
const SUMMARY_COLUMNS = {
  id: connection.id,
  type: connection.type,
  host: connection.host,
  state: connection.state,
  lastFour: connection.lastFour,
  setBy: connection.setBy,
  setAt: connection.setAt,
  lastCheckAt: connection.lastCheckAt,
  lastCheckError: connection.lastCheckError,
  retiredAt: connection.retiredAt,
  ownerId: connection.ownerId,
};

type SummaryRow = Awaited<ReturnType<typeof selectSummaries>>[number];

function selectSummaries(db: AppDrizzle) {
  return db
    .select(SUMMARY_COLUMNS)
    .from(connection)
    .orderBy(asc(connection.type), asc(connection.setAt), asc(connection.id));
}

function toSummary(row: SummaryRow): ConnectionSummary {
  return {
    id: row.id,
    type: row.type,
    host: row.host,
    state: row.state,
    lastFour: row.lastFour,
    setBy: row.setBy ?? undefined,
    setAt: row.setAt,
    lastCheckAt: row.lastCheckAt ?? undefined,
    lastCheckError: row.lastCheckError ?? undefined,
    retiredAt: row.retiredAt ?? undefined,
    awaitsOwner: isAwaitingOwner(row) ? true : undefined,
  };
}

/** The `github` token in use that no check has read the owner of yet. */
function isAwaitingOwner(row: SummaryRow): boolean {
  return (
    row.type === ConnectionTypes.GITHUB &&
    row.state === ConnectionStates.ACTIVE &&
    row.ownerId === null
  );
}

function mintConnectionId(): ConnectionId {
  const id = randomUUID();
  if (!isConnectionId(id)) {
    throw new Error("randomUUID answered a value that is no UUID");
  }
  return id;
}

/** The states a new save of a type clears: an unchecked secret and a refused one. */
const REPLACED_BY_A_SAVE = [
  ConnectionStates.PENDING,
  ConnectionStates.REJECTED,
];

/** Answers how many rows it deleted. */
async function deleteUnusedRows(
  tx: AppDrizzle,
  type: ConnectionType,
): Promise<number> {
  const isUnusedRowOfType = and(
    eq(connection.type, type),
    inArray(connection.state, REPLACED_BY_A_SAVE),
  );
  const deleted = await tx
    .delete(connection)
    .where(isUnusedRowOfType)
    .returning({ id: connection.id });
  return deleted.length;
}

function isLiveRowOfType(type: ConnectionType) {
  return and(eq(connection.type, type), inArray(connection.state, LIVE_STATES));
}

async function holdsLiveRow(
  tx: AppDrizzle,
  type: ConnectionType,
): Promise<boolean> {
  const rows = await tx
    .select({ id: connection.id })
    .from(connection)
    .where(isLiveRowOfType(type))
    .limit(1);
  return rows.length > 0;
}

/**
 * Retires the type's live row, which keeps its sealed secret. `except` names
 * the row taking its place. Answers whether a row was retired.
 */
async function retireLiveRow(
  tx: AppDrizzle,
  type: ConnectionType,
  except?: ConnectionId,
): Promise<boolean> {
  const isReplacedRow =
    except === undefined
      ? isLiveRowOfType(type)
      : and(isLiveRowOfType(type), ne(connection.id, except));
  const retired = await tx
    .update(connection)
    .set({ state: ConnectionStates.RETIRED, retiredAt: sql`now()` })
    .where(isReplacedRow)
    .returning({ id: connection.id });
  return retired.length > 0;
}

/** A row's type and state, read inside its type's lock so no other transition moves it meanwhile. */
interface LockedRow {
  readonly type: ConnectionType;
  readonly state: ConnectionState;
}

/**
 * Takes the lock of the row's type, then reads the row again: the state a
 * transition judges is the one no save, check or removal can still change.
 */
async function lockRow(
  tx: AppDrizzle,
  id: ConnectionId,
): Promise<LockedRow | undefined> {
  const columns = { type: connection.type, state: connection.state };
  const [found] = await tx
    .select(columns)
    .from(connection)
    .where(eq(connection.id, id));
  if (found === undefined) {
    return undefined;
  }
  await lockTypeSaves(tx, found.type);
  const [locked] = await tx
    .select(columns)
    .from(connection)
    .where(eq(connection.id, id));
  return locked;
}

/** A check's result on a row in use: its state, when it ran, and its error or none. */
async function recordLiveCheck(
  db: AppDrizzle,
  id: ConnectionId,
  state: ConnectionState,
  error: string | null,
  ownerId?: ReviewerId,
): Promise<boolean> {
  const written = await db
    .update(connection)
    .set({
      state,
      lastCheckAt: sql`now()`,
      lastCheckError: error,
      ownerId: ownerId ?? sql`${connection.ownerId}`,
    })
    .where(and(eq(connection.id, id), inArray(connection.state, LIVE_STATES)))
    .returning({ id: connection.id });
  return written.length > 0;
}

function capCheckError(error: string): string {
  return error.slice(0, CONNECTION_CHECK_ERROR_MAX_LENGTH);
}

async function activatePending(
  tx: AppDrizzle,
  id: ConnectionId,
  type: ConnectionType,
  ownerId: ReviewerId | undefined,
): Promise<boolean> {
  // Retired first: the type holds one live row at a time.
  await retireLiveRow(tx, type, id);
  const activated = await tx
    .update(connection)
    .set({
      state: ConnectionStates.ACTIVE,
      lastCheckAt: sql`now()`,
      lastCheckError: null,
      ownerId: ownerId ?? null,
    })
    .where(
      and(
        eq(connection.id, id),
        eq(connection.state, ConnectionStates.PENDING),
      ),
    )
    .returning({ id: connection.id });
  return activated.length > 0;
}

async function rejectPending(
  tx: AppDrizzle,
  id: ConnectionId,
  type: ConnectionType,
  error: string,
): Promise<boolean> {
  // The type keeps one rejected row: an older one gives way to this refusal.
  const isOlderRejectedRow = and(
    eq(connection.type, type),
    eq(connection.state, ConnectionStates.REJECTED),
  );
  await tx.delete(connection).where(isOlderRejectedRow);
  const rejected = await tx
    .update(connection)
    .set({
      state: ConnectionStates.REJECTED,
      sealedSecret: null,
      lastCheckAt: sql`now()`,
      lastCheckError: error,
    })
    .where(
      and(
        eq(connection.id, id),
        eq(connection.state, ConnectionStates.PENDING),
      ),
    )
    .returning({ id: connection.id });
  return rejected.length > 0;
}

/** How long a row checked at `lastCheckAt` waits before an Operator's request checks it again; 0 once it may. */
function computeRecheckWaitMs(lastCheckAt: Date | null, now: Date): number {
  if (lastCheckAt === null) {
    return 0;
  }
  const sinceCheckMs = now.getTime() - lastCheckAt.getTime();
  return Math.max(0, CONNECTION_RECHECK_MIN_INTERVAL_MS - sinceCheckMs);
}

/**
 * Whether the type's re-check job waits, runs or sits in a retry's backoff.
 * A lock older than any check runs is not a run: its worker died, and the
 * request queues a new check beside it.
 */
function isCheckUnderWay(queued: QueueJobState | undefined): boolean {
  if (queued === undefined) {
    return false;
  }
  if (queued.locked) {
    return queued.lockAgeMs < CONNECTION_CHECK_STALE_LOCK_MS;
  }
  return queued.hasAttemptsLeft;
}

/** The states that refuse a secret the instance found itself: one in use, and one an Operator replaced or removed. */
const HELD_BY_AN_OPERATOR = [...LIVE_STATES, ConnectionStates.RETIRED];

async function holdsOperatorRow(
  tx: AppDrizzle,
  type: ConnectionType,
): Promise<boolean> {
  const rows = await tx
    .select({ id: connection.id })
    .from(connection)
    .where(
      and(
        eq(connection.type, type),
        inArray(connection.state, HELD_BY_AN_OPERATOR),
      ),
    )
    .limit(1);
  return rows.length > 0;
}

const SEALED_COLUMNS = {
  id: connection.id,
  type: connection.type,
  host: connection.host,
  state: connection.state,
  keyRef: connection.keyRef,
  sealedSecret: connection.sealedSecret,
  lastCheckAt: connection.lastCheckAt,
  lastCheckError: connection.lastCheckError,
};

type SealedColumnsRow = Omit<
  SealedConnection,
  "sealedSecret" | "lastCheckAt" | "lastCheckError"
> & {
  readonly sealedSecret: string | null;
  readonly lastCheckAt: Date | null;
  readonly lastCheckError: string | null;
};

function toSealed(row: SealedColumnsRow): SealedConnection | undefined {
  if (row.sealedSecret === null) {
    return undefined;
  }
  return {
    ...row,
    sealedSecret: row.sealedSecret,
    lastCheckAt: row.lastCheckAt ?? undefined,
    lastCheckError: row.lastCheckError ?? undefined,
  };
}

function keepSealed(rows: readonly SealedColumnsRow[]): SealedConnection[] {
  return rows.map(toSealed).filter((row) => row !== undefined);
}

/**
 * One row sealed again under the current key ref. `undefined` when its old
 * key does not open it. The write names the sealed text it read, so a row
 * replaced meanwhile is left alone.
 */
async function resealRow(
  db: AppDrizzle,
  row: SealedConnection,
  input: ResealInput,
): Promise<Result<boolean | undefined, CryptoError>> {
  const opened = await openConnectionSecret(input.keyProvider, row);
  if (!opened.ok) {
    return { ok: true, value: undefined };
  }
  const sealed = await sealConnectionSecret(
    input.keyProvider,
    input.keyRef,
    opened.value,
    { id: row.id, type: row.type, host: row.host },
  );
  if (!sealed.ok) {
    return sealed;
  }

  const written = await db
    .update(connection)
    .set({ sealedSecret: sealed.value, keyRef: input.keyRef })
    .where(
      and(
        eq(connection.id, row.id),
        eq(connection.sealedSecret, row.sealedSecret),
      ),
    )
    .returning({ id: connection.id });
  return { ok: true, value: written.length > 0 };
}

export function createConnectionStore(handle: AppDatabase): ConnectionStore {
  const db = internal(handle);

  return traceStore("connections", {
    async list() {
      const rows = await selectSummaries(db);
      return rows.map(toSummary);
    },

    async listSealed() {
      const rows = await db
        .select(SEALED_COLUMNS)
        .from(connection)
        .where(isNotNull(connection.sealedSecret))
        .orderBy(asc(connection.type), asc(connection.setAt));
      return keepSealed(rows);
    },

    async findSealed(id) {
      const rows = await db
        .select(SEALED_COLUMNS)
        .from(connection)
        .where(eq(connection.id, id));
      return keepSealed(rows)[0];
    },

    async findFallbackToken() {
      const [row] = await db
        .select({ ...SEALED_COLUMNS, ownerId: connection.ownerId })
        .from(connection)
        .where(
          and(
            eq(connection.type, ConnectionTypes.GITHUB),
            eq(connection.state, ConnectionStates.ACTIVE),
          ),
        );
      if (row === undefined) {
        return undefined;
      }
      const sealed = toSealed(row);
      if (sealed === undefined) {
        return undefined;
      }
      return { ...sealed, ownerId: row.ownerId ?? undefined };
    },

    async savePending(input) {
      const id = mintConnectionId();
      const sealed = await sealConnectionSecret(
        input.keyProvider,
        input.keyRef,
        input.secret,
        { id, type: input.type, host: input.host },
      );
      if (!sealed.ok) {
        return sealed;
      }

      const saved = await writeSealed(() =>
        db.transaction(async (tx) => {
          await lockTypeSaves(tx, input.type);
          await deleteUnusedRows(tx, input.type);
          const replacesLive = await holdsLiveRow(tx, input.type);
          const rows = await tx
            .insert(connection)
            .values({
              id,
              type: input.type,
              host: input.host,
              state: ConnectionStates.PENDING,
              sealedSecret: sealed.value,
              keyRef: input.keyRef,
              lastFour: deriveLastFour(input.type, input.secret),
              setBy: input.setBy ?? null,
            })
            .returning(SUMMARY_COLUMNS);
          // In the row's transaction: a pending row always has its check queued.
          await addConnectionCheckJob(tx, id);
          return { rows, replacesLive };
        }),
      );
      const row = saved.rows[0];
      if (row === undefined) {
        throw new Error("a connection insert returned no row");
      }
      return {
        ok: true,
        value: { connection: toSummary(row), replacesLive: saved.replacesLive },
      };
    },

    async saveFirstActive(input) {
      const id = mintConnectionId();
      const sealed = await sealConnectionSecret(
        input.keyProvider,
        input.keyRef,
        input.secret,
        { id, type: input.type, host: input.host },
      );
      if (!sealed.ok) {
        return sealed;
      }

      const saved = await writeSealed(() =>
        db.transaction(async (tx) => {
          await lockTypeSaves(tx, input.type);
          if (await holdsOperatorRow(tx, input.type)) {
            return [];
          }
          return tx
            .insert(connection)
            .values({
              id,
              type: input.type,
              host: input.host,
              state: ConnectionStates.ACTIVE,
              sealedSecret: sealed.value,
              keyRef: input.keyRef,
              lastFour: deriveLastFour(input.type, input.secret),
              setBy: null,
            })
            .returning(SUMMARY_COLUMNS);
        }),
      );
      const row = saved[0];
      return {
        ok: true,
        value: row === undefined ? undefined : toSummary(row),
      };
    },

    markFailing(id, error) {
      return recordLiveCheck(
        db,
        id,
        ConnectionStates.FAILING,
        capCheckError(error),
      );
    },

    async markUnopenable(id, error) {
      // No check ran, so `last_check_at` stays: a check asked for once the
      // row opens again is not refused as too soon.
      const written = await db
        .update(connection)
        .set({
          state: ConnectionStates.FAILING,
          lastCheckError: capCheckError(error),
        })
        .where(
          and(eq(connection.id, id), inArray(connection.state, LIVE_STATES)),
        )
        .returning({ id: connection.id });
      return written.length > 0;
    },

    activate(id, ownerId) {
      return db.transaction(async (tx) => {
        const row = await lockRow(tx, id);
        if (row === undefined) {
          return false;
        }
        if (row.state === ConnectionStates.PENDING) {
          return activatePending(tx, id, row.type, ownerId);
        }
        return recordLiveCheck(tx, id, ConnectionStates.ACTIVE, null, ownerId);
      });
    },

    reject(id, error) {
      const capped = capCheckError(error);
      return db.transaction(async (tx) => {
        const row = await lockRow(tx, id);
        if (row === undefined) {
          return undefined;
        }
        if (row.state === ConnectionStates.PENDING) {
          const rejected = await rejectPending(tx, id, row.type, capped);
          return rejected ? ConnectionStates.REJECTED : undefined;
        }
        const failing = await recordLiveCheck(
          tx,
          id,
          ConnectionStates.FAILING,
          capped,
        );
        return failing ? ConnectionStates.FAILING : undefined;
      });
    },

    requestRecheck(type, now) {
      return db.transaction(async (tx): Promise<RecheckRequest> => {
        await lockTypeSaves(tx, type);
        const [live] = await tx
          .select({ id: connection.id, lastCheckAt: connection.lastCheckAt })
          .from(connection)
          .where(
            and(
              eq(connection.type, type),
              inArray(connection.state, LIVE_STATES),
            ),
          );
        if (live === undefined) {
          return { outcome: RecheckOutcomes.NO_CONNECTION };
        }

        const waitMs = computeRecheckWaitMs(live.lastCheckAt, now);
        if (waitMs > 0) {
          const retryAfterSeconds = Math.ceil(waitMs / MS_PER_SECOND);
          return { outcome: RecheckOutcomes.TOO_SOON, retryAfterSeconds };
        }

        // `last_check_at` moves only when a check ends with a verdict, and
        // graphile runs a keyed job again at once when one is locked or has
        // failed before. So a check that waits, runs or sits in a retry's
        // backoff refuses the request itself.
        const queued = await readQueueJob(tx, getConnectionRecheckJobKey(type));
        if (isCheckUnderWay(queued)) {
          return {
            outcome: RecheckOutcomes.TOO_SOON,
            retryAfterSeconds:
              CONNECTION_RECHECK_MIN_INTERVAL_MS / MS_PER_SECOND,
          };
        }

        await addConnectionRecheckJob(tx, live.id, type);
        return { outcome: RecheckOutcomes.QUEUED };
      });
    },

    remove(type) {
      return db.transaction(async (tx): Promise<ConnectionRemoval> => {
        await lockTypeSaves(tx, type);
        const retiredLive = await retireLiveRow(tx, type);
        const deletedUnused = await deleteUnusedRows(tx, type);
        return { retiredLive, deletedUnused };
      });
    },

    async purgeRetired(now) {
      const cutoff = new Date(
        now.getTime() - ConnectionLimits.RETIRED_RETENTION_MS,
      );
      const isPastRetention = and(
        eq(connection.state, ConnectionStates.RETIRED),
        lt(connection.retiredAt, cutoff),
      );
      const purged = await db
        .delete(connection)
        .where(isPastRetention)
        .returning({ id: connection.id });
      return purged.length;
    },

    async reseal(input) {
      const rows = await db
        .select(SEALED_COLUMNS)
        .from(connection)
        .where(
          and(
            isNotNull(connection.sealedSecret),
            ne(connection.keyRef, input.keyRef),
          ),
        )
        .orderBy(asc(connection.type), asc(connection.setAt));

      let resealed = 0;
      const unopenable: ConnectionRef[] = [];
      for (const row of keepSealed(rows)) {
        const outcome = await resealRow(db, row, input);
        if (!outcome.ok) {
          return outcome;
        }
        if (outcome.value === undefined) {
          unopenable.push({ id: row.id, type: row.type });
        } else if (outcome.value) {
          resealed += 1;
        }
      }
      return { ok: true, value: { resealed, unopenable } };
    },
  });
}
