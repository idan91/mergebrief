// The `requeue-stranded-heads` task: a worker that dies between a job's pickup
// and its claim leaves the job locked and the head with nobody to run it.
// Instance-wide, not ctx-bound.
import type { Logger } from "logging";
import {
  JobPriorities,
  requeueStrandedHeads,
  type AppDatabase,
} from "persistence";
import { buildScheduledJobCrontab } from "./scheduled-job-crontab";

export const REQUEUE_STRANDED_HEADS_TASK = "requeue-stranded-heads";

/** Every minute, ahead of queued briefs. */
export const REQUEUE_STRANDED_HEADS_CRONTAB = buildScheduledJobCrontab(
  "* * * * *",
  REQUEUE_STRANDED_HEADS_TASK,
  JobPriorities.RESCUE,
);

export interface RequeueStrandedHeadsTaskDeps {
  readonly handle: AppDatabase;
  readonly log: Logger;
}

/** Graphile's `Task` shape; the cron payload is unused. */
export function createRequeueStrandedHeadsTask(
  deps: RequeueStrandedHeadsTaskDeps,
): () => Promise<void> {
  return async function requeueHeads(): Promise<void> {
    const requeued = await requeueStrandedHeads(deps.handle);

    if (requeued > 0) {
      deps.log.warn(
        `requeue-stranded-heads: queued ${requeued} heads again, their jobs stayed locked with no claim`,
      );
    }
  };
}
