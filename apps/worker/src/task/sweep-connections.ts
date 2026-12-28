// The `sweep-connections` task: deletes replaced and removed Connections
// once their 24 hours are up, on graphile's cron. Instance-wide: a
// Connection holds no installation. Always on: a retired key is kept only
// so the output secret guard still scans for it while runs that began on it
// may still finish.
import type { Logger } from "logging";
import { createConnectionStore, type AppDatabase } from "persistence";
import { buildScheduledJobCrontab } from "./scheduled-job-crontab";

export const SWEEP_CONNECTIONS_TASK = "sweep-connections";

/** Hourly, off the hour and away from the other sweeps' minutes. */
export const SWEEP_CONNECTIONS_CRONTAB = buildScheduledJobCrontab(
  "53 * * * *",
  SWEEP_CONNECTIONS_TASK,
);

export interface SweepConnectionsTaskDeps {
  readonly handle: AppDatabase;
  readonly log: Logger;
}

/** Graphile's `Task` shape; the cron payload is unused. */
export function createSweepConnectionsTask(
  deps: SweepConnectionsTaskDeps,
): () => Promise<void> {
  const store = createConnectionStore(deps.handle);
  return async function sweepConnections(): Promise<void> {
    const deleted = await store.purgeRetired(new Date());

    if (deleted > 0) {
      deps.log.info(
        `sweep-connections: deleted ${deleted} retired Connections past their 24 hours`,
      );
    }
  };
}
