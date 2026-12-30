// Seeded sequences of reads and transactions on node-postgres's own pool and
// on the checked one, through the same pauses and faults: the checked pool
// serves no less, runs nothing twice and loses no connection. Runs only
// against MERGEBRIEF_TEST_POSTGRES_URL: skipped locally when unset, red under CI.
import { sql } from "drizzle-orm";
import { Client, type Pool } from "pg";
import {
  afterAll,
  afterEach,
  beforeAll,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import {
  closeDb,
  createDb,
  internal,
  type AppDatabase,
} from "../src/db/handle";
import { buildNamedPostgresUrl, readTestPostgresUrl } from "../src/testing";
import { openFaultyLink, type FaultyLink } from "./faulty-link";

const databaseUrl = readTestPostgresUrl(process.env);
const realSetTimeout = globalThis.setTimeout;
/** The last two keep callers waiting until just before main gives up on them. */
const SEEDS = [1, 2, 3, 4, 24, 25];
const BURSTS = 4;
const OPERATIONS = 8;
const MAX_CONNECTIONS = 3;
const IDLE_TIMEOUT_MS = 180_000;
const SHORT_PAUSE_MS = 500;
const LONG_PAUSE_MS = 60_000;
/** Just over the second a kept connection has to answer in. */
const SLOW_ANSWER_MS = 1_100;
/** Coarser steps add up to an answer that is late only on this clock. */
const STEP_MS = 10;
/** Main's 10 seconds for a connection, one check, and the slowest statements. */
const LONGEST_BURST_MS = 17_000;
const SETTLE_MS = 100;
const LONGEST_ANSWER_WAITS = 2_000;

type Fault = "none" | "end" | "drop" | "slow";
type OperationKind = "read" | "commit" | "rollback";

interface Subject {
  readonly name: string;
  readonly link: FaultyLink;
  readonly handle: AppDatabase;
  readonly pool: Pool;
}

interface Operation {
  readonly id: string;
  readonly kind: OperationKind;
}

class Rollback extends Error {}

/** A linear congruential generator: the same steps for the same seed. */
function makePicker(seed: number): <Item>(items: readonly Item[]) => Item {
  let state = seed;
  return (items) => {
    state = (state * 48_271) % 2_147_483_647;
    return items[state % items.length] as (typeof items)[number];
  };
}

function waitForIo(ms = 1): Promise<void> {
  return new Promise((resolve) => {
    realSetTimeout(resolve, ms);
  });
}

describe.skipIf(databaseUrl === undefined)("checked pool under faults", () => {
  const url = databaseUrl ?? "";
  const admin = new Client({ connectionString: url });
  const subjects: Subject[] = [];

  async function openSubject(
    name: string,
    options: { idleTimeoutMs?: number },
  ): Promise<Subject> {
    const link = await openFaultyLink(buildNamedPostgresUrl(url, name));
    const handle = createDb(link.url, {
      maxConnections: MAX_CONNECTIONS,
      ...options,
    });
    const pool = Reflect.get(internal(handle), "$client") as Pool;
    const subject = { name, link, handle, pool };
    subjects.push(subject);
    return subject;
  }

  async function run(
    { name, handle }: Subject,
    { id, kind }: Operation,
  ): Promise<void> {
    const db = internal(handle);
    const note = sql`select note_pool_fault(${`${name}/${id}`})`;
    if (kind === "read") {
      await db.execute(note);
      return;
    }
    const transaction = db.transaction(async (tx) => {
      await tx.execute(note);
      if (kind === "rollback") {
        throw new Rollback();
      }
    });
    await transaction.catch((error: unknown) => {
      if (!(error instanceof Rollback)) {
        throw error;
      }
    });
  }

  async function applyFault(fault: Fault, subject: Subject): Promise<void> {
    subject.link.delayAnswers(fault === "slow" ? SLOW_ANSWER_MS : 0);
    if (fault === "drop") {
      subject.link.dropSilently();
    }
    if (fault === "end") {
      await admin.query(
        "select pg_terminate_backend(pid) from pg_stat_activity where application_name = $1",
        [subject.name],
      );
      await vi.waitUntil(() => subject.pool.totalCount === 0);
    }
  }

  /** Fake time stands still while Postgres works, so a busy machine is no slow database. */
  async function waitForAnswers(): Promise<void> {
    for (let wait = 0; wait < LONGEST_ANSWER_WAITS; wait++) {
      await waitForIo();
      if (!subjects.some(({ link }) => link.isAwaitingAnswer())) {
        return;
      }
    }
  }

  /** The operations each pool served, by id. */
  async function runBurst(
    operations: readonly Operation[],
  ): Promise<Map<Subject, string[]>> {
    const served = new Map<Subject, string[]>(
      subjects.map((subject) => [subject, []]),
    );
    const settled: string[] = [];
    for (const subject of subjects) {
      for (const operation of operations) {
        run(subject, operation)
          .then(
            () => served.get(subject)?.push(operation.id),
            () => undefined,
          )
          .finally(() => settled.push(operation.id));
      }
    }
    const expected = subjects.length * operations.length;
    for (let ms = 0; ms < LONGEST_BURST_MS; ms += STEP_MS) {
      if (settled.length === expected) {
        break;
      }
      await waitForAnswers();
      await vi.advanceTimersByTimeAsync(STEP_MS);
    }
    expect(settled).toHaveLength(expected);
    return served;
  }

  async function countRuns(name: string): Promise<Map<string, number>> {
    const { rows } = await admin.query<{ operation: string; runs: number }>(
      "select operation, count(*)::int as runs from pool_fault_run where operation like $1 group by 1",
      [`${name}/%`],
    );
    return new Map(rows.map((row) => [row.operation, row.runs]));
  }

  beforeAll(async () => {
    await admin.connect();
    await admin.query(`
      drop table if exists pool_fault_run cascade;
      create table pool_fault_run (operation text);
      create or replace function note_pool_fault(text) returns void
        language sql volatile as 'insert into pool_fault_run values ($1)';
    `);
  });

  afterEach(async () => {
    vi.useRealTimers();
    for (const { handle, link } of subjects.splice(0)) {
      await closeDb(handle);
      link.close();
    }
  });

  afterAll(async () => {
    await admin.query("drop table if exists pool_fault_run cascade");
    await admin.query("drop function if exists note_pool_fault(text)");
    await admin.end();
  });

  it.each(SEEDS)("serves what a plain pool serves, seed %i", async (seed) => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
    const pick = makePicker(seed);
    const plain = await openSubject(`plain-${seed}-${process.pid}`, {});
    const checked = await openSubject(`checked-${seed}-${process.pid}`, {
      idleTimeoutMs: IDLE_TIMEOUT_MS,
    });

    for (let burst = 0; burst < BURSTS; burst++) {
      const pauseMs = pick([SHORT_PAUSE_MS, LONG_PAUSE_MS, LONG_PAUSE_MS]);
      const faults: Fault[] = ["none", "end", "slow"];
      // Either pool hangs on a connection dropped within its trusted time.
      const canDrop = pauseMs === LONG_PAUSE_MS;
      const fault = pick<Fault>(canDrop ? [...faults, "drop", "drop"] : faults);
      const operations = Array.from({ length: OPERATIONS }, (_, index) => ({
        id: `${burst}-${index}`,
        kind: pick<OperationKind>(["read", "commit", "rollback"]),
      }));

      await vi.advanceTimersByTimeAsync(pauseMs);
      await Promise.all(subjects.map((subject) => applyFault(fault, subject)));
      const served = await runBurst(operations);
      const servedChecked = served.get(checked) ?? [];
      const servedPlain = served.get(plain) ?? [];
      const runs = await countRuns(checked.name);

      const wrongRuns = operations.filter(({ id, kind }) => {
        const count = runs.get(`${checked.name}/${id}`) ?? 0;
        const wasServed = servedChecked.includes(id);
        const expectedRuns = wasServed && kind !== "rollback" ? 1 : 0;
        return wasServed ? count !== expectedRuns : count > 1;
      });

      expect(servedChecked.length).toBeGreaterThanOrEqual(servedPlain.length);
      expect(wrongRuns).toEqual([]);
    }

    await waitForIo(SETTLE_MS);
    expect(checked.pool.waitingCount).toBe(0);
    expect(checked.pool.idleCount).toBe(checked.pool.totalCount);
  });
});
