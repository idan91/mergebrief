// The session settings a connection carries when `createDb` hands it out.
// PGlite never goes through the pool, so this suite runs only against a real
// Postgres named by MERGEBRIEF_TEST_POSTGRES_URL: skipped locally when unset,
// red under CI.
import { sql } from "drizzle-orm";
import { Client } from "pg";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  closeDb,
  createDb,
  internal,
  type AppDatabase,
} from "../src/db/handle";
import { readTestPostgresUrl } from "../src/testing";

const databaseUrl = readTestPostgresUrl(process.env);
const POOL_SIZE = 3;

interface SessionFacts extends Record<string, unknown> {
  readonly jit: string;
  readonly pid: number;
}

/** Asks for JIT in the DSN, so the suite fails without the pool's own setting
 * whatever the server's default is. */
function buildJitOnUrl(serverUrl: string): string {
  const url = new URL(serverUrl);
  url.searchParams.set("options", "-c jit=on");
  return url.toString();
}

/** The sleep keeps the connection busy, so parallel reads each take their own. */
async function readSession(handle: AppDatabase): Promise<SessionFacts> {
  const result = await internal(handle).execute<SessionFacts>(
    sql`select current_setting('jit') as jit, pg_backend_pid() as pid, pg_sleep(0.1)`,
  );
  return (result as unknown as { rows: SessionFacts[] }).rows[0]!;
}

describe.skipIf(databaseUrl === undefined)(
  "createDb sessions on real Postgres",
  () => {
    let handle: AppDatabase;
    let admin: Client;

    beforeEach(async () => {
      const url = buildJitOnUrl(databaseUrl!);
      handle = createDb(url, { maxConnections: POOL_SIZE });
      admin = new Client({ connectionString: url });
      await admin.connect();
    });

    afterEach(async () => {
      await closeDb(handle);
      await admin.end();
    });

    it("turns JIT off on every connection of the pool", async () => {
      const control = await admin.query("select current_setting('jit') as jit");
      const sessions = await Promise.all(
        Array.from({ length: POOL_SIZE }, () => readSession(handle)),
      );

      expect(control.rows).toEqual([{ jit: "on" }]);
      expect(new Set(sessions.map((session) => session.pid)).size).toBe(
        POOL_SIZE,
      );
      expect(sessions.map((session) => session.jit)).toEqual(
        Array.from({ length: POOL_SIZE }, () => "off"),
      );
    });

    it("turns JIT off on the connection that replaces a dropped one", async () => {
      const first = await readSession(handle);
      await admin.query("select pg_terminate_backend($1, 5000)", [first.pid]);

      // The pool may learn of the drop only from the next query's failure.
      const second = await readSession(handle).catch(() => readSession(handle));

      expect(second.pid).not.toBe(first.pid);
      expect(second.jit).toBe("off");
    });
  },
);
