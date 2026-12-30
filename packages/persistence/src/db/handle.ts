// `createDb` is the only way to a live handle and returns the opaque
// `AppDatabase`, so a caller outside the package can only hand it to
// `createTenantRepository`. `internal()` must never be re-exported from `index.ts`.
import { Pool, type ClientBase, type PoolConfig } from "pg";
import { drizzle } from "drizzle-orm/node-postgres";
import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
import { CheckedPool, TRUSTED_IDLE_MS } from "./checked-pool";

/** Driver-agnostic so the node-postgres and PGlite handles both satisfy it. */
export type AppDrizzle = PgDatabase<PgQueryResultHKT>;

/** The handle a `transaction` callback receives. */
export type Tx = Parameters<Parameters<AppDrizzle["transaction"]>[0]>[0];

/** Module-private brand key: not exported, so `AppDatabase` is opaque outside. */
const INTERNAL: unique symbol = Symbol("persistence.db.internal");

interface DbCore {
  readonly db: AppDrizzle;
  readonly pool: Pool | undefined;
}

export interface AppDatabase {
  readonly [INTERNAL]: DbCore;
}

/** A pool checkout waits this long, then fails, instead of queueing forever. */
const POOL_CONNECTION_TIMEOUT_MS = 10_000;

export interface CreateDbOptions {
  /**
   * Postgres ending a client, idle in the pool or checked out by a
   * transaction. Omitted, the error is dropped and the client's next query
   * fails loudly.
   */
  readonly onError?: (error: Error) => void;
  /** Absent, node-postgres's own default of 10 applies. */
  readonly maxConnections?: number;
  /**
   * How long an unused connection stays open. Absent, node-postgres's own
   * default of 10 seconds applies. Above it only a few stay that long, and
   * each is checked before its next use.
   */
  readonly idleTimeoutMs?: number;
}

/** Only a pool that keeps connections past the trusted time has any to check. */
function openPool(config: PoolConfig): Pool {
  return (config.idleTimeoutMillis ?? 0) > TRUSTED_IDLE_MS
    ? new CheckedPool(config)
    : new Pool(config);
}

/**
 * Postgres prices the Inbox's per-row subqueries past its JIT threshold, then
 * compiles for longer than the statement runs. A statement and not a startup
 * option: PgBouncer refuses `jit` there, and `options` in the DSN replaces ours.
 */
async function disableJit(client: ClientBase): Promise<void> {
  await client.query("set jit = off");
}

export function createDb(
  connectionString: string,
  options: CreateDbOptions = {},
): AppDatabase {
  const pool = openPool({
    connectionString,
    max: options.maxConnections,
    connectionTimeoutMillis: POOL_CONNECTION_TIMEOUT_MS,
    // The pool awaits this before it hands the new connection out.
    onConnect: disableJit,
    idleTimeoutMillis: options.idleTimeoutMs,
  });
  // Forward only the error: pg also passes the PoolClient, whose options carry the password.
  function forwardError(error: Error): void {
    options.onError?.(error);
  }
  pool.on("error", forwardError);
  // pg-pool listens on a client only while it is idle. A checked-out client
  // with no `'error'` listener crashes the process when Postgres ends it; the
  // transaction's next statement fails instead, and release discards it.
  pool.on("acquire", (client) => {
    client.on("error", forwardError);
  });
  pool.on("release", (_error, client) => {
    client.removeListener("error", forwardError);
  });
  return { [INTERNAL]: { db: openDrizzle(pool), pool } };
}

/**
 * On a pool, drizzle sends `begin` before the `try` that gives the connection
 * back, so each failed `begin` would cost the pool one until restart. On a
 * client it leaves the checkout to its caller. A connection that failed its
 * `begin` is closed: Postgres may be ending it, and the next caller would get
 * it before its socket closes.
 */
function openDrizzle(pool: Pool): AppDrizzle {
  const db = drizzle(pool);
  db.transaction = async (run, config) => {
    const client = await pool.connect();
    let hasBegun = false;
    try {
      return await drizzle(client).transaction((tx) => {
        hasBegun = true;
        return run(tx);
      }, config);
    } finally {
      client.release(!hasBegun);
    }
  };
  return db;
}

export function fromDrizzle(db: AppDrizzle): AppDatabase {
  return { [INTERNAL]: { db, pool: undefined } };
}

export function internal(handle: AppDatabase): AppDrizzle {
  return handle[INTERNAL].db;
}

/** Closes the owned pool; a `fromDrizzle` handle owns none. */
export async function closeDb(handle: AppDatabase): Promise<void> {
  await handle[INTERNAL].pool?.end();
}

/** Resolves `false`, never throws, when the database is unreachable. */
export async function pingDb(handle: AppDatabase): Promise<boolean> {
  try {
    await handle[INTERNAL].db.execute("select 1");
    return true;
  } catch {
    return false;
  }
}
