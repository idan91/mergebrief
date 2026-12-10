// The scheduled audit sweep: the boot guard on its crontab line, and the
// task itself against a real migrated schema (the `persistence/testing` PGlite
// harness). Rows are seeded through the harness's raw window because ageing a
// row is not something the audit writer offers. The window is the Instance
// setting the task reads once at its start.
import { describe, expect, it } from "vitest";
import { createLogger, type Logger } from "logging";
import {
  SettingChangeKinds,
  createInstanceSettingsReader,
  createInstanceSettingsStore,
  type InstanceSettingsReader,
} from "persistence";
import { InstanceConfigKeys } from "types/instance-config";
import { assertScheduledTasksRegistered, startWorker } from "../src/runner";
import {
  createSweepAuditTask,
  SWEEP_AUDIT_CRONTAB,
  SWEEP_AUDIT_TASK,
} from "../src/task/sweep-audit";
import { captureLogger } from "./generate/helpers";
import { registerSharedPglite, type SharedPglite } from "./shared-pglite";

const TENANT = 4001n;
const OTHER_TENANT = 4002n;

const MS_PER_DAY = 24 * 60 * 60 * 1000;

function daysAgo(days: number): Date {
  return new Date(Date.now() - days * MS_PER_DAY);
}

async function seedAged(
  harness: SharedPglite,
  installationId: bigint,
  occurredAt: Date,
): Promise<void> {
  await harness.raw(
    `insert into audit_log (installation_id, occurred_at, actor_type, operation, outcome)
     values ($1, $2, 'system', 'generate', 'ok')`,
    [installationId, occurredAt],
  );
}

async function auditRows(
  harness: SharedPglite,
): Promise<Record<string, unknown>[]> {
  return harness.raw("select * from audit_log order by id");
}

function silentLogger(): Logger {
  return createLogger({ env: { LOG_LEVEL: "error" } });
}

async function storeAuditWindow(
  harness: SharedPglite,
  value: unknown,
): Promise<void> {
  const store = createInstanceSettingsStore(harness.handle);
  await store.save({
    change: {
      kind: SettingChangeKinds.SET_VALUE,
      key: InstanceConfigKeys.AUDIT_RETENTION,
      // A raw row, as a hand edit or an older release could leave it.
      value: JSON.parse(JSON.stringify(value)),
    },
    readRevision: await store.readRevision(),
  });
}

interface CountingReader {
  readonly reader: InstanceSettingsReader;
  readonly countReads: () => number;
}

function makeCountingReader(harness: SharedPglite): CountingReader {
  const inner = createInstanceSettingsReader(
    createInstanceSettingsStore(harness.handle),
  );
  let reads = 0;
  return {
    reader: {
      read: () => {
        reads += 1;
        return inner.read();
      },
    },
    countReads: () => reads,
  };
}

async function seedAgedRows(harness: SharedPglite): Promise<void> {
  await seedAged(harness, TENANT, daysAgo(400));
  await seedAged(harness, TENANT, daysAgo(10));
}

describe("sweep-audit schedule", () => {
  it("refuses the boot itself, before it touches the database", async () => {
    // The unreachable DSN is the assertion: if the guard ever moves after the
    // migration step, this rejects with a connection error instead.
    await expect(
      startWorker({
        databaseUrl: "postgres://nobody@127.0.0.1:1/none",
        taskList: { generate: () => Promise.resolve() },
        crontab: SWEEP_AUDIT_CRONTAB,
      }),
    ).rejects.toThrow(/not a registered task/);
  });

  it("refuses a boot whose crontab names a task nobody registered", () => {
    // graphile queues jobs for an unknown task identifier without complaint;
    // this guard is what turns that silent drift into a boot failure.
    expect(() =>
      assertScheduledTasksRegistered(SWEEP_AUDIT_CRONTAB, {
        [SWEEP_AUDIT_TASK]: () => Promise.resolve(),
      }),
    ).not.toThrow();
    expect(() =>
      assertScheduledTasksRegistered(SWEEP_AUDIT_CRONTAB, {
        generate: () => Promise.resolve(),
      }),
    ).toThrow(/not a registered task/);
  });
});

describe("sweep-audit task", () => {
  const harness = registerSharedPglite();

  it("erases rows past the stored window in every installation", async () => {
    await storeAuditWindow(harness, 30);
    await seedAged(harness, TENANT, daysAgo(120));
    await seedAged(harness, TENANT, daysAgo(90));
    await seedAged(harness, TENANT, daysAgo(10));
    await seedAged(harness, OTHER_TENANT, daysAgo(200));

    await createSweepAuditTask({
      handle: harness.handle,
      settings: makeCountingReader(harness).reader,
      log: silentLogger(),
    })();

    const remaining = await auditRows(harness);
    // The kept row, plus the sweep's own entry per installation swept.
    expect(remaining).toHaveLength(3);
    const sweeps = remaining.filter((row) => row["operation"] === "delete");
    expect(
      new Map(
        sweeps.map((row) => [String(row["installation_id"]), row["metadata"]]),
      ),
    ).toEqual(
      new Map([
        [String(TENANT), { count: 2 }],
        [String(OTHER_TENANT), { count: 1 }],
      ]),
    );
  });

  it("erases nothing when no window is stored", async () => {
    await seedAgedRows(harness);

    await createSweepAuditTask({
      handle: harness.handle,
      settings: makeCountingReader(harness).reader,
      log: silentLogger(),
    })();

    expect(await auditRows(harness)).toHaveLength(2);
  });

  it.each([["keep-a-month"], [7], [29], [-30], [30.5], [{ days: 30 }]])(
    "reads a stored window of %j as forever and names only its key",
    async (stored) => {
      await storeAuditWindow(harness, stored);
      await seedAgedRows(harness);
      const capture = captureLogger();

      await createSweepAuditTask({
        handle: harness.handle,
        settings: makeCountingReader(harness).reader,
        log: capture.logger,
      })();

      expect(await auditRows(harness)).toHaveLength(2);
      const lines = capture.readLines();
      expect(lines).toHaveLength(1);
      expect(lines[0]).toMatchObject({
        level: "error",
        key: InstanceConfigKeys.AUDIT_RETENTION,
      });
      expect(lines[0]).not.toHaveProperty("value");
      expect(JSON.stringify(lines)).not.toContain("keep-a-month");
    },
  );

  it("takes one settings reading at its start", async () => {
    await storeAuditWindow(harness, 30);
    await seedAgedRows(harness);
    const counting = makeCountingReader(harness);

    await createSweepAuditTask({
      handle: harness.handle,
      settings: counting.reader,
      log: silentLogger(),
    })();

    expect(counting.countReads()).toBe(1);
  });
});
