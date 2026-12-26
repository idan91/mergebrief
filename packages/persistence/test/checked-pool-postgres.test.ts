// The pool against real backends: PGlite has one connection, no server to end
// it and no network to drop it. Runs only against MERGEBRIEF_TEST_POSTGRES_URL: skipped locally when
// unset, red under CI.
import { sql } from "drizzle-orm";
import { Client } from "pg";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  closeDb,
  createDb,
  internal,
  type AppDatabase,
  type CreateDbOptions,
} from "../src/db/handle";
import {
  buildNamedPostgresUrl,
  readTestPostgresUrl,
  waitUntil,
} from "../src/testing";
import { openFaultyLink } from "./faulty-link";

const databaseUrl = readTestPostgresUrl(process.env);
const POOL_APPLICATION = "idle-pool";
const PAGE_READS = 10;
const KEPT_CONNECTIONS = 3;
const IDLE_TIMEOUT_MS = 180_000;
const READER_PAUSE_MS = 120_000;
const CLIENT_END_WAIT_MS = 5_000;

describe.skipIf(databaseUrl === undefined)("idle pool on real Postgres", () => {
  const url = databaseUrl ?? "";
  const admin = { client: new Client({ connectionString: url }) };
  const opened: AppDatabase[] = [];

  function openPool(options: CreateDbOptions, target = url): AppDatabase {
    const handle = createDb(buildNamedPostgresUrl(target, POOL_APPLICATION), {
      maxConnections: PAGE_READS,
      ...options,
    });
    opened.push(handle);
    return handle;
  }

  /** Each read sleeps, so ten at once need ten connections. */
  async function readPage(handle: AppDatabase): Promise<void> {
    const reads = Array.from({ length: PAGE_READS }, () =>
      internal(handle).execute(sql`select pg_sleep(0.05)`),
    );
    await Promise.all(reads);
  }

  async function listBackends(): Promise<number[]> {
    const result = await admin.client.query<{ pid: number }>(
      "select pid from pg_stat_activity where application_name = $1 order by pid",
      [POOL_APPLICATION],
    );
    return result.rows.map((row) => row.pid);
  }

  beforeEach(async () => {
    vi.useFakeTimers({
      toFake: ["setTimeout", "clearTimeout", "Date"],
      shouldAdvanceTime: true,
    });
    admin.client = new Client({ connectionString: url });
    await admin.client.connect();
  });

  afterEach(async () => {
    vi.useRealTimers();
    for (const handle of opened.splice(0)) {
      await closeDb(handle);
    }
    await admin.client.end();
  });

  it("serves the page after a pause on the three connections it kept", async () => {
    const handle = openPool({ idleTimeoutMs: IDLE_TIMEOUT_MS });
    await readPage(handle);
    const held = await listBackends();

    await vi.advanceTimersByTimeAsync(READER_PAUSE_MS);
    await expect.poll(listBackends).toHaveLength(KEPT_CONNECTIONS);
    const kept = await listBackends();
    await readPage(handle);

    expect(held).toHaveLength(PAGE_READS);
    expect(held).toEqual(expect.arrayContaining(kept));
    expect(await listBackends()).toEqual(expect.arrayContaining(kept));
  });

  it("lets every connection go once the idle time passes", async () => {
    const handle = openPool({ idleTimeoutMs: IDLE_TIMEOUT_MS });
    await readPage(handle);

    await vi.advanceTimersByTimeAsync(IDLE_TIMEOUT_MS);

    await expect.poll(listBackends).toEqual([]);
  });

  it("serves the next page after Postgres ends every idle connection", async () => {
    const errors: Error[] = [];
    const handle = openPool({
      idleTimeoutMs: IDLE_TIMEOUT_MS,
      onError: (error) => errors.push(error),
    });
    await readPage(handle);
    const held = await listBackends();

    await admin.client.query(
      "select pg_terminate_backend(pid) from pg_stat_activity where application_name = $1",
      [POOL_APPLICATION],
    );
    await waitUntil(() => errors.length >= PAGE_READS, CLIENT_END_WAIT_MS);
    await readPage(handle);

    const reopened = await listBackends();
    expect(reopened).toHaveLength(PAGE_READS);
    expect(reopened.filter((pid) => held.includes(pid))).toEqual([]);
  });

  it("serves the next page on new connections after the link drops silently", async () => {
    const link = await openFaultyLink(url);
    try {
      const handle = openPool({ idleTimeoutMs: IDLE_TIMEOUT_MS }, link.url);
      await readPage(handle);
      const held = await listBackends();

      await vi.advanceTimersByTimeAsync(READER_PAUSE_MS);
      link.dropSilently();
      await readPage(handle);

      const reopened = await listBackends();
      const fresh = reopened.filter((pid) => !held.includes(pid));
      expect(fresh).toHaveLength(PAGE_READS - KEPT_CONNECTIONS);
    } finally {
      link.close();
    }
  });

  it("asks a connection again only after a pause", async () => {
    const queried = vi.spyOn(Client.prototype, "query");
    const handle = openPool({
      idleTimeoutMs: IDLE_TIMEOUT_MS,
      maxConnections: 1,
    });
    const read = () => internal(handle).execute(sql`select 2`);
    const checks = () =>
      queried.mock.calls.filter(([query]) =>
        JSON.stringify(query).includes("select 1"),
      ).length;

    await read();
    await read();
    const withoutPause = checks();
    await vi.advanceTimersByTimeAsync(READER_PAUSE_MS);
    await read();
    await read();
    const afterPause = checks();
    queried.mockRestore();

    expect(withoutPause).toBe(0);
    expect(afterPause).toBe(1);
  });
});
