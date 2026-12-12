// Saves, checks and removals of one type's secret from many connections at
// once leave one pending row, one live row and a check queued for every row
// stored. PGlite runs one connection, so this suite runs only against a real
// Postgres named by MERGEBRIEF_TEST_POSTGRES_URL: skipped locally when unset,
// red under CI. Connections are instance-wide, so it runs on a database of
// its own, with the graphile stub standing in for the queue.
import { sql } from "drizzle-orm";
import { ConnectionStates, ConnectionTypes } from "types/connections";
import { describe, expect, it, onTestFinished } from "vitest";
import {
  closeDb,
  createDb,
  internal,
  type AppDatabase,
} from "../src/db/handle";
import { createConnectionStore } from "../src/stores/connections";
import { openConnectionSecret } from "../src/stores/connections/seal";
import type {
  ConnectionStore,
  ConnectionSummary,
} from "../src/stores/connections/types";
import {
  installGraphileStub,
  readTestPostgresUrl,
  seedConnection,
} from "../src/testing";
import {
  TEST_KEY_PROVIDER,
  TEST_KEY_REF,
  registerOwnPostgres,
} from "./helpers";

const databaseUrl = readTestPostgresUrl(process.env);
const own = registerOwnPostgres(databaseUrl);
const CONCURRENT_SAVES = 8;
const RACE_ROUNDS = 6;
const SECRET_PREFIX = "sk-ant-api03-not-a-real-key-number-";
const HOST = "https://api.anthropic.com";
const LIVE_STATES: readonly string[] = [
  ConnectionStates.ACTIVE,
  ConnectionStates.FAILING,
];

describe.skipIf(databaseUrl === undefined)(
  "the Connection store on real Postgres",
  () => {
    let stubbed = false;

    /** A pooled handle on the file's database, emptied of Connections and jobs. */
    async function openHandle(): Promise<AppDatabase> {
      const handle = createDb(own.url, { maxConnections: CONCURRENT_SAVES });
      onTestFinished(() => closeDb(handle));
      if (!stubbed) {
        await installGraphileStub(handle);
        stubbed = true;
      }
      const db = internal(handle);
      await db.execute(sql`delete from connection`);
      await db.execute(sql`delete from graphile_worker.jobs`);
      return handle;
    }

    function savePending(store: ConnectionStore, index: number) {
      return store.savePending({
        type: ConnectionTypes.ANTHROPIC,
        host: HOST,
        secret: `${SECRET_PREFIX}${index}`,
        setBy: undefined,
        keyProvider: TEST_KEY_PROVIDER,
        keyRef: TEST_KEY_REF,
      });
    }

    async function saveOnePending(
      store: ConnectionStore,
      index: number,
    ): Promise<ConnectionSummary> {
      const saved = await savePending(store, index);
      if (!saved.ok) {
        throw new Error(`setup: save failed (${saved.error.code})`);
      }
      return saved.value.connection;
    }

    function seedLive(handle: AppDatabase): Promise<ConnectionSummary> {
      return seedConnection(handle, {
        type: ConnectionTypes.ANTHROPIC,
        state: ConnectionStates.ACTIVE,
        host: HOST,
        secret: `${SECRET_PREFIX}live`,
        keyProvider: TEST_KEY_PROVIDER,
        keyRef: TEST_KEY_REF,
      });
    }

    async function readJobIds(handle: AppDatabase): Promise<string[]> {
      const jobs = await internal(handle)
        .select({
          connectionId: sql<string>`job.payload->>'connection_id'`,
        })
        .from(sql`graphile_worker.jobs as job`);
      return jobs.map((job) => job.connectionId);
    }

    async function countByState(
      store: ConnectionStore,
      states: readonly string[],
    ): Promise<number> {
      const rows = await store.list();
      return rows.filter((row) => states.includes(row.state)).length;
    }

    it("keeps one pending row when saves of a type race", async () => {
      const handle = await openHandle();
      const store = createConnectionStore(handle);

      const saves = await Promise.all(
        Array.from({ length: CONCURRENT_SAVES }, (_unused, index) =>
          savePending(store, index),
        ),
      );

      const rows = await store.list();
      const [sealed] = await store.listSealed();
      if (sealed === undefined) {
        throw new Error("expected the surviving row to hold a secret");
      }
      const opened = await openConnectionSecret(TEST_KEY_PROVIDER, sealed);
      expect(saves.every((save) => save.ok)).toBe(true);
      expect(rows.map((row) => row.state)).toEqual([ConnectionStates.PENDING]);
      expect(opened).toMatchObject({ ok: true });
    });

    it("queues a check for every save and for the row that is left", async () => {
      const handle = await openHandle();
      const store = createConnectionStore(handle);

      await Promise.all(
        Array.from({ length: CONCURRENT_SAVES }, (_unused, index) =>
          savePending(store, index),
        ),
      );

      const [pending] = await store.list();
      const jobIds = await readJobIds(handle);
      expect(jobIds).toHaveLength(CONCURRENT_SAVES);
      expect(jobIds).toContain(pending?.id);
    });

    it("seals one live row when first boots of a type race", async () => {
      const handle = await openHandle();
      const store = createConnectionStore(handle);

      const saves = await Promise.all(
        Array.from({ length: CONCURRENT_SAVES }, (_unused, index) =>
          store.saveFirstActive({
            type: ConnectionTypes.ANTHROPIC,
            host: HOST,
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
      expect(await readJobIds(handle)).toEqual([]);
    });

    it("retires the older live row in the activation's transaction", async () => {
      const handle = await openHandle();
      const store = createConnectionStore(handle);
      const older = await seedLive(handle);
      const pending = await saveOnePending(store, 0);

      const activated = await store.activate(pending.id);

      const rows = await store.list();
      const states = new Map(rows.map((row) => [row.id, row.state]));
      expect(activated).toBe(true);
      expect(states.get(older.id)).toBe(ConnectionStates.RETIRED);
      expect(states.get(pending.id)).toBe(ConnectionStates.ACTIVE);
    });

    it("leaves no key in use when a removal races a passing check", async () => {
      const handle = await openHandle();
      const store = createConnectionStore(handle);

      for (let round = 0; round < RACE_ROUNDS; round += 1) {
        await seedLive(handle);
        const pending = await saveOnePending(store, round);

        await Promise.all([
          store.activate(pending.id),
          store.remove(ConnectionTypes.ANTHROPIC),
        ]);

        expect(await countByState(store, LIVE_STATES)).toBe(0);
        expect(await countByState(store, [ConnectionStates.PENDING])).toBe(0);
      }
    });

    it("holds one live row when a check races a newer save", async () => {
      const handle = await openHandle();
      const store = createConnectionStore(handle);

      for (let round = 0; round < RACE_ROUNDS; round += 1) {
        const first = await saveOnePending(store, round);

        const [activated] = await Promise.all([
          store.activate(first.id),
          savePending(store, round + RACE_ROUNDS),
        ]);

        const live = await countByState(store, LIVE_STATES);
        expect(live).toBeLessThanOrEqual(1);
        expect(await countByState(store, [ConnectionStates.PENDING])).toBe(1);
        expect(activated).toBe(live === 1);
        await store.remove(ConnectionTypes.ANTHROPIC);
      }
    });

    it("keeps a live row's secret when a failed check races a pass", async () => {
      const handle = await openHandle();
      const store = createConnectionStore(handle);
      const live = await seedLive(handle);

      const [state, activated] = await Promise.all([
        store.reject(live.id, "401 key revoked"),
        store.activate(live.id),
      ]);

      const sealed = await store.findSealed(live.id);
      expect(state).toBe(ConnectionStates.FAILING);
      expect(activated).toBe(true);
      expect(LIVE_STATES).toContain(sealed?.state);
    });
  },
);
