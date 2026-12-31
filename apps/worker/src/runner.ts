// Boot app-schema migrations before graphile's queue migrations, both under persistence's
// migration lock, then start the runner. Graphile owns graceful signal handling,
// job claiming and its pool; main releases the persistence pool after runner.promise settles.
import {
  parseCrontab,
  run,
  runMigrations,
  type Logger as GraphileLogger,
  type Runner,
  type RunnerOptions,
  type TaskList,
} from "graphile-worker";
import type { Logger } from "logging";
import type { Mutable } from "types/utils";
import {
  ensureAppSchema,
  type EnsureAppSchemaOptions,
  type MigrateCommand,
} from "persistence";

/** One slot keeps a self-hosted worker's spend and memory bounded by default. */
const DEFAULT_CONCURRENCY = 1;
/** Stays under graphile's 10 s idle connection limit, or slots reconnect on most polls. */
const QUEUE_POLL_INTERVAL_MS = 5_000;
/** graphile holds a connection per slot plus its listener and its job release. */
const LARGE_POOL_SPARE_CONNECTIONS = 2;
/** A Connection check is short, so one slot serves them all: its listener, and one connection to claim and release on. */
const CHECK_SLOTS = 1;
const CHECK_POOL_CONNECTIONS = 2;

/** The second runner: the large pool's tasks, drained by their own slots. */
export interface LargePoolOptions {
  readonly taskList: TaskList;
  readonly concurrency: number;
}

/** Every runner as one: listening once all listen, stopped and settled together. */
export interface WorkerRunner {
  /** Settles when every runner stopped; rejects when one failed. */
  readonly promise: Promise<void>;
  stop(): Promise<void>;
}

export interface StartWorkerOptions {
  readonly databaseUrl: string;
  /** The registered tasks: `generate`, `recover-generation` and the scheduled sweeps in production. */
  readonly taskList: TaskList;
  /** Crontab text for the scheduled jobs. REQUIRED, so a refactor cannot drop
   * the schedule and leave a green build with nothing sweeping. */
  readonly crontab: string;
  readonly concurrency?: number;
  /** The large pool beside the first runner; omitted starts none. */
  readonly largePool?: LargePoolOptions;
  /** Drained by a slot of their own, so a saved key's check never waits behind generations; omitted starts none. */
  readonly checkTasks?: TaskList;
  /** graphile's own pool size (`DATABASE_POOL_MAX`); omitted = graphile's 10. */
  readonly poolMax?: number;
  /** The logging-boundary adapter, omitted = graphile's console default. */
  readonly logger?: GraphileLogger;
  /** false = check-only (refuse boot when the schema is behind instead of
   * applying DDL). Omitted = apply. */
  readonly autoMigrate?: boolean;
  /** Recorded in `instance_version` once the schema is current; omitted
   * leaves the row alone (tests). Needs `log` to say so. */
  readonly runningVersion?: string;
  readonly log?: Logger;
  /** Named in a check-only refusal; omitted = the checkout command. */
  readonly migrateCommand?: MigrateCommand;
  /** Runs once the schema is current and before any job is claimed: the first-boot copy of Instance settings, then the boot settings reading. */
  readonly afterMigrations?: () => Promise<void>;
}

/**
 * graphile registers a crontab naming an unknown task without complaint and
 * then queues jobs nobody claims, and it never notices a schedule the task
 * list has dropped either. Both drifts are silent in production, so the boot
 * refuses instead.
 */
export function assertScheduledTasksRegistered(
  crontab: string,
  taskList: TaskList,
): void {
  for (const item of parseCrontab(crontab)) {
    if (!Object.hasOwn(taskList, item.task)) {
      throw new Error(
        `worker boot: crontab schedules "${item.task}", which is not a registered task`,
      );
    }
  }
}

function migrateQueue(connectionString: string): Promise<void> {
  return runMigrations({ connectionString });
}

/**
 * Resolve once listening; the runner's promise settles on shutdown. With
 * autoMigrate false, check app-schema currency read-only and refuse stale
 * databases. Graphile still owns its schema and performs a read-only no-op
 * when current. The crontab rides the first runner only; every other
 * runner drains its own task list and nothing scheduled.
 */
export async function startWorker(
  options: StartWorkerOptions,
): Promise<WorkerRunner> {
  // Before any DDL: a schedule nobody handles is a config error, and a config
  // error must not migrate first.
  assertScheduledTasksRegistered(options.crontab, options.taskList);
  const schemaOptions: Mutable<EnsureAppSchemaOptions> = {
    autoMigrate: options.autoMigrate ?? true,
    migrateQueue,
  };
  if (options.runningVersion !== undefined) {
    schemaOptions.runningVersion = options.runningVersion;
  }
  if (options.log !== undefined) {
    schemaOptions.log = options.log;
  }
  if (options.migrateCommand !== undefined) {
    schemaOptions.migrateCommand = options.migrateCommand;
  }
  const ensured = await ensureAppSchema(options.databaseUrl, schemaOptions);
  if (!ensured.ok) {
    throw new Error(`worker boot: ${ensured.error.message}`);
  }
  await options.afterMigrations?.();

  const runnerOptions: RunnerOptions = {
    connectionString: options.databaseUrl,
    concurrency: options.concurrency ?? DEFAULT_CONCURRENCY,
    pollInterval: QUEUE_POLL_INTERVAL_MS,
    taskList: options.taskList,
    crontab: options.crontab,
    // The process owns its stop signals, so its shutdown path can close the
    // pool and flush spans before exiting; graphile's would re-raise first.
    noHandleSignals: true,
  };

  if (options.logger !== undefined) {
    runnerOptions.logger = options.logger;
  }
  if (options.poolMax !== undefined) {
    runnerOptions.maxPoolSize = options.poolMax;
  }

  const runners = [await run(runnerOptions)];
  try {
    const { largePool, checkTasks } = options;
    if (largePool !== undefined) {
      const maxPoolSize = largePool.concurrency + LARGE_POOL_SPARE_CONNECTIONS;
      runners.push(await runBeside(options, { ...largePool, maxPoolSize }));
    }
    if (checkTasks !== undefined) {
      const checkPool = {
        taskList: checkTasks,
        concurrency: CHECK_SLOTS,
        maxPoolSize: CHECK_POOL_CONNECTIONS,
      };
      runners.push(await runBeside(options, checkPool));
    }
    return joinRunners(runners);
  } catch (error) {
    // A started runner may already hold job locks; a process that exits
    // with it running strands them until graphile's lock timeout.
    await joinRunners(runners).stop();
    throw error;
  }
}

/**
 * One more runner on the first one's database and logger, with a pool sized
 * to its own slots: graphile opens one pool per `run()`.
 */
function runBeside(
  options: StartWorkerOptions,
  pool: Pick<RunnerOptions, "taskList" | "concurrency" | "maxPoolSize">,
): Promise<Runner> {
  const poolOptions: RunnerOptions = {
    ...pool,
    connectionString: options.databaseUrl,
    pollInterval: QUEUE_POLL_INTERVAL_MS,
    noHandleSignals: true,
    // Graphile reads an empty crontab string as unset and looks for a crontab file.
    parsedCronItems: [],
  };
  if (options.logger !== undefined) {
    poolOptions.logger = options.logger;
  }
  return run(poolOptions);
}

function joinRunners(runners: readonly Runner[]): WorkerRunner {
  return {
    promise: Promise.all(runners.map((runner) => runner.promise)).then(
      () => undefined,
    ),
    async stop() {
      await Promise.all(runners.map((runner) => runner.stop()));
    },
  };
}
