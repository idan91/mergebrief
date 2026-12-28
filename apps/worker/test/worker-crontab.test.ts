// graphile's cron over a real Postgres, with the clock moved under it the way
// a sleeping laptop moves it: the timer fires late and every missed run is
// queued at once. Runs only against MERGEBRIEF_TEST_POSTGRES_URL: skipped
// locally when unset, red under CI.
import { EventEmitter } from "node:events";
import {
  Logger as GraphileLogger,
  makeWorkerUtils,
  parseCrontab,
  run,
  runMigrations,
  runOnce,
  type TaskList,
  type WorkerEvents,
  type WorkerUtils,
} from "graphile-worker";
import { JobPriorities } from "persistence";
import {
  createFreshPostgresDatabase,
  readTestPostgresUrl,
} from "persistence/testing";
import { QueueTasks } from "types";
import { afterEach, describe, expect, it, vi } from "vitest";
import { REQUEUE_STRANDED_HEADS_TASK } from "../src/task/requeue-stranded-heads";
import { SWEEP_CONNECTIONS_TASK } from "../src/task/sweep-connections";
import { WORKER_CRONTAB } from "../src/worker-crontab";

const serverUrl = readTestPostgresUrl(process.env);
const SILENT_GRAPHILE_LOGGER = new GraphileLogger(() => () => undefined);
const TEST_TIMEOUT_MS = 60_000;

/** Half a second before a minute, so graphile's next timer is due at once. */
const FELL_ASLEEP_AT = "2026-01-05T00:52:59.500Z";
/** One tick later: `sweep-connections` runs at :53. */
const FIRST_TICK_AT = "2026-01-05T00:53:59.500Z";
const FIRST_TICK = "2026-01-05T00:53:00.000Z";
const WOKE_AT = "2026-01-06T00:53:59.500Z";
const LAST_MISSED_TICK = "2026-01-06T00:53:00.000Z";

const SCHEDULED_TASKS = parseCrontab(WORKER_CRONTAB).map((item) => item.task);

function getExpectedPriority(task: string): number {
  return task === REQUEUE_STRANDED_HEADS_TASK
    ? JobPriorities.RESCUE
    : JobPriorities.SCHEDULED;
}

interface QueuedJobCount {
  readonly task: string;
  readonly waiting: number;
  readonly running: number;
}

async function countJobs(utils: WorkerUtils): Promise<QueuedJobCount[]> {
  const counted = await utils.withPgClient((client) =>
    client.query<QueuedJobCount>(
      `select task_identifier as task,
              count(*) filter (where locked_at is null)::int as waiting,
              count(*) filter (where locked_at is not null)::int as running
         from graphile_worker.jobs group by 1 order by 1`,
    ),
  );
  return counted.rows;
}

function waitForTick(events: WorkerEvents, tick: string): Promise<void> {
  return new Promise((resolve) => {
    events.on("cron:scheduled", ({ timestamp }) => {
      if (timestamp === Date.parse(tick)) {
        resolve();
      }
    });
  });
}

async function withQueue(
  test: (url: string, utils: WorkerUtils) => Promise<void>,
): Promise<void> {
  const database = await createFreshPostgresDatabase(serverUrl ?? "");
  const connection = {
    connectionString: database.url,
    logger: SILENT_GRAPHILE_LOGGER,
  };
  try {
    await runMigrations(connection);
    const utils = await makeWorkerUtils(connection);
    try {
      await test(database.url, utils);
    } finally {
      await utils.release();
    }
  } finally {
    await database.drop();
  }
}

/** Starts graphile's cron, then moves the clock to each stop in turn. */
async function startCron(url: string, taskList: TaskList) {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date(FELL_ASLEEP_AT) });
  const events: WorkerEvents = new EventEmitter();
  const runner = await run({
    connectionString: url,
    logger: SILENT_GRAPHILE_LOGGER,
    noHandleSignals: true,
    crontab: WORKER_CRONTAB,
    taskList,
    events,
  });
  return {
    async moveClock(now: string, lastTick: string): Promise<void> {
      const ticked = waitForTick(events, lastTick);
      vi.setSystemTime(new Date(now));
      await ticked;
    },
    stop: () => runner.stop(),
  };
}

afterEach(() => {
  vi.useRealTimers();
});

describe("WORKER_CRONTAB", () => {
  it("keys every scheduled job by its task and runs all but the rescue after briefs", () => {
    const items = parseCrontab(WORKER_CRONTAB);

    expect(items.map((item) => item.options)).toEqual(
      SCHEDULED_TASKS.map((task) =>
        expect.objectContaining({
          jobKey: task,
          jobKeyMode: "replace",
          priority: getExpectedPriority(task),
        }),
      ),
    );
    expect(SCHEDULED_TASKS.toSorted()).toEqual([
      "reconcile-webhook-deliveries",
      "requeue-stranded-heads",
      "sweep-audit",
      "sweep-connections",
      "sweep-generation-parts",
      "sweep-pull-requests",
      "sweep-sessions",
      "sweep-webhook-deliveries",
    ]);
  });
});

describe.skipIf(serverUrl === undefined)("a day asleep", () => {
  it(
    "leaves one waiting copy of each scheduled job",
    () =>
      withQueue(async (url, utils) => {
        const cron = await startCron(url, { idle: () => undefined });
        await cron.moveClock(WOKE_AT, LAST_MISSED_TICK);
        await cron.stop();

        expect(await countJobs(utils)).toEqual(
          SCHEDULED_TASKS.toSorted().map((task) => ({
            task,
            waiting: 1,
            running: 0,
          })),
        );
      }),
    TEST_TIMEOUT_MS,
  );

  it(
    "leaves one more waiting behind a copy that is running",
    () =>
      withQueue(async (url, utils) => {
        const started = Promise.withResolvers<void>();
        const release = Promise.withResolvers<void>();
        const cron = await startCron(url, {
          [SWEEP_CONNECTIONS_TASK]: () => {
            started.resolve();
            return release.promise;
          },
        });
        try {
          await cron.moveClock(FIRST_TICK_AT, FIRST_TICK);
          await started.promise;
          await cron.moveClock(WOKE_AT, LAST_MISSED_TICK);

          expect(await countJobs(utils)).toContainEqual({
            task: SWEEP_CONNECTIONS_TASK,
            waiting: 1,
            running: 1,
          });
        } finally {
          release.resolve();
          await cron.stop();
        }
      }),
    TEST_TIMEOUT_MS,
  );

  it(
    "runs the rescue, then a requested brief, and an automatic explanation last",
    () =>
      withQueue(async (url, utils) => {
        const cron = await startCron(url, { idle: () => undefined });
        await cron.moveClock(WOKE_AT, LAST_MISSED_TICK);
        await cron.stop();
        await utils.addJob(
          QueueTasks.EXPLANATION,
          {},
          {
            priority: JobPriorities.AUTOMATIC,
          },
        );
        await utils.addJob(
          QueueTasks.GENERATE,
          {},
          {
            priority: JobPriorities.NORMAL,
          },
        );

        const order: string[] = [];
        const tasks = [
          ...SCHEDULED_TASKS,
          QueueTasks.EXPLANATION,
          QueueTasks.GENERATE,
        ];
        await runOnce({
          connectionString: url,
          logger: SILENT_GRAPHILE_LOGGER,
          concurrency: 1,
          taskList: Object.fromEntries(
            tasks.map((task) => [task, () => void order.push(task)]),
          ),
        });

        expect(order.slice(0, 2)).toEqual([
          REQUEUE_STRANDED_HEADS_TASK,
          QueueTasks.GENERATE,
        ]);
        expect(order.at(-1)).toBe(QueueTasks.EXPLANATION);
        expect(order).toHaveLength(tasks.length);
      }),
    TEST_TIMEOUT_MS,
  );
});
