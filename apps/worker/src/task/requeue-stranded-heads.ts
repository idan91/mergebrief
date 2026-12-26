// The `requeue-stranded-heads` task: a worker that dies between a job's pickup
// and its claim leaves the job locked and the head with nobody to run it.
// Instance-wide, not ctx-bound.
import { requeueStrandedHeads, type AppDatabase } from "persistence";
import type { Logger } from "logging";

export const REQUEUE_STRANDED_HEADS_TASK = "requeue-stranded-heads";

/** Every minute, ahead of queued briefs, and one waiting at most. */
export const REQUEUE_STRANDED_HEADS_CRONTAB = `* * * * * ${REQUEUE_STRANDED_HEADS_TASK} ?jobKey=${REQUEUE_STRANDED_HEADS_TASK}&jobKeyMode=preserve_run_at&priority=-1`;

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
