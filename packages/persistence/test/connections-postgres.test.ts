// Saves of one type's secret from many connections at once leave one pending
// row and refuse none. PGlite runs one connection, so this suite runs only
// against a real Postgres named by MERGEBRIEF_TEST_POSTGRES_URL: skipped
// locally when unset, red under CI.
import { sql } from "drizzle-orm";
import { ConnectionStates, ConnectionTypes } from "types/connections";
import { describe, expect, it } from "vitest";
import { closeDb, createDb, internal } from "../src/db/handle";
import { createConnectionStore } from "../src/stores/connections";
import { openConnectionSecret } from "../src/stores/connections/seal";
import { readTestPostgresUrl } from "../src/testing";
import { TEST_KEY_PROVIDER, TEST_KEY_REF, connectMigrated } from "./helpers";

const databaseUrl = readTestPostgresUrl(process.env);
const CONCURRENT_SAVES = 8;
const SECRET_PREFIX = "sk-ant-api03-not-a-real-key-number-";

describe.skipIf(databaseUrl === undefined)(
  "saving a pending Connection on real Postgres",
  () => {
    it("keeps one pending row when saves of a type race", async () => {
      if (databaseUrl === undefined) {
        throw new Error("unreachable");
      }
      await closeDb(await connectMigrated(databaseUrl));
      const handle = createDb(databaseUrl, {
        maxConnections: CONCURRENT_SAVES,
      });
      const db = internal(handle);
      await db.execute(sql`delete from connection`);

      try {
        const store = createConnectionStore(handle);
        const saves = await Promise.all(
          Array.from({ length: CONCURRENT_SAVES }, (_unused, index) =>
            store.savePending({
              type: ConnectionTypes.ANTHROPIC,
              host: "api.anthropic.com",
              secret: `${SECRET_PREFIX}${index}`,
              setBy: undefined,
              keyProvider: TEST_KEY_PROVIDER,
              keyRef: TEST_KEY_REF,
            }),
          ),
        );

        const rows = await store.list();
        const [sealed] = await store.listSealed();
        if (sealed === undefined) {
          throw new Error("expected the surviving row to hold a secret");
        }
        const opened = await openConnectionSecret(TEST_KEY_PROVIDER, sealed);
        expect(saves.every((save) => save.ok)).toBe(true);
        expect(rows.map((row) => row.state)).toEqual([
          ConnectionStates.PENDING,
        ]);
        expect(opened).toMatchObject({ ok: true });
      } finally {
        await db.execute(sql`delete from connection`);
        await closeDb(handle);
      }
    });

    it("seals one live row when first boots of a type race", async () => {
      if (databaseUrl === undefined) {
        throw new Error("unreachable");
      }
      await closeDb(await connectMigrated(databaseUrl));
      const handle = createDb(databaseUrl, {
        maxConnections: CONCURRENT_SAVES,
      });
      const db = internal(handle);
      await db.execute(sql`delete from connection`);

      try {
        const store = createConnectionStore(handle);
        const saves = await Promise.all(
          Array.from({ length: CONCURRENT_SAVES }, (_unused, index) =>
            store.saveFirstActive({
              type: ConnectionTypes.ANTHROPIC,
              host: "api.anthropic.com",
              secret: `${SECRET_PREFIX}${index}`,
              keyProvider: TEST_KEY_PROVIDER,
              keyRef: TEST_KEY_REF,
            }),
          ),
        );

        const stored = saves.filter(
          (save) => save.ok && save.value !== undefined,
        );
        const rows = await store.list();
        expect(saves.every((save) => save.ok)).toBe(true);
        expect(stored).toHaveLength(1);
        expect(rows.map((row) => row.state)).toEqual([ConnectionStates.ACTIVE]);
      } finally {
        await db.execute(sql`delete from connection`);
        await closeDb(handle);
      }
    });
  },
);
