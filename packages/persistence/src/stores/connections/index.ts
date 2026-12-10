// Connections, instance-wide and never behind a scope: the secrets the
// instance holds for outside services, one row per saved secret. `list` is the
// read for every process that opens no secret and selects no sealed column.
import { randomUUID } from "node:crypto";
import { and, asc, eq, inArray, isNotNull, ne, sql } from "drizzle-orm";
import { ConnectionStates, type ConnectionType } from "types/connections";
import type { Result } from "types/utils";
import type { CryptoError } from "../../auth/crypto";
import { type AppDatabase, type AppDrizzle, internal } from "../../db/handle";
import { connection } from "../../schema/connection";
import { isConnectionId, type ConnectionId } from "../../types";
import { traceStore } from "../trace-store";
import { CONNECTION_CHECK_ERROR_MAX_LENGTH } from "./consts";
import { openConnectionSecret, sealConnectionSecret } from "./seal";
import type {
  ConnectionRef,
  ConnectionStore,
  ConnectionSummary,
  ResealInput,
  SealedConnection,
} from "./types";
import { deriveLastFour } from "./utils";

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
  };
}

function mintConnectionId(): ConnectionId {
  const id = randomUUID();
  if (!isConnectionId(id)) {
    throw new Error("randomUUID answered a value that is no UUID");
  }
  return id;
}

/**
 * Serializes the saves of one type. Two that race would both find no pending
 * row to delete, and the second insert would break the one-pending index.
 */
async function lockTypeSaves(
  tx: AppDrizzle,
  type: ConnectionType,
): Promise<void> {
  const lockKey = `connection:${type}`;
  await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${lockKey}))`);
}

/** The states a new save of a type clears: an unchecked secret and a refused one. */
const REPLACED_BY_A_SAVE = [
  ConnectionStates.PENDING,
  ConnectionStates.REJECTED,
];

async function deleteUnusedRows(
  tx: AppDrizzle,
  type: ConnectionType,
): Promise<void> {
  const isUnusedRowOfType = and(
    eq(connection.type, type),
    inArray(connection.state, REPLACED_BY_A_SAVE),
  );
  await tx.delete(connection).where(isUnusedRowOfType);
}

/** The states of the secret in use. */
const LIVE_STATES = [ConnectionStates.ACTIVE, ConnectionStates.FAILING];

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
};

function keepSealed(
  rows: readonly (Omit<SealedConnection, "sealedSecret"> & {
    sealedSecret: string | null;
  })[],
): SealedConnection[] {
  const sealed: SealedConnection[] = [];
  for (const row of rows) {
    if (row.sealedSecret !== null) {
      sealed.push({ ...row, sealedSecret: row.sealedSecret });
    }
  }
  return sealed;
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

      const saved = await db.transaction(async (tx) => {
        await lockTypeSaves(tx, input.type);
        await deleteUnusedRows(tx, input.type);
        return tx
          .insert(connection)
          .values({
            id,
            type: input.type,
            host: input.host,
            state: ConnectionStates.PENDING,
            sealedSecret: sealed.value,
            keyRef: input.keyRef,
            lastFour: deriveLastFour(input.secret),
            setBy: input.setBy ?? null,
          })
          .returning(SUMMARY_COLUMNS);
      });
      const row = saved[0];
      if (row === undefined) {
        throw new Error("a connection insert returned no row");
      }
      return { ok: true, value: toSummary(row) };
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

      const saved = await db.transaction(async (tx) => {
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
            lastFour: deriveLastFour(input.secret),
            setBy: null,
          })
          .returning(SUMMARY_COLUMNS);
      });
      const row = saved[0];
      return {
        ok: true,
        value: row === undefined ? undefined : toSummary(row),
      };
    },

    async markFailing(id, error) {
      const marked = await db
        .update(connection)
        .set({
          state: ConnectionStates.FAILING,
          lastCheckAt: sql`now()`,
          lastCheckError: error.slice(0, CONNECTION_CHECK_ERROR_MAX_LENGTH),
        })
        .where(
          and(eq(connection.id, id), inArray(connection.state, LIVE_STATES)),
        )
        .returning({ id: connection.id });
      return marked.length > 0;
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
