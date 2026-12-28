// The `sweep-pull-requests` task: pull request retention on graphile's cron.
// Instance-wide, not ctx-bound: the window is an Instance setting, read once
// when the task starts. Unset retention keeps everything; the task still runs
// and deletes nothing, so an upgrade never starts erasing an adopter's briefs
// on its own.
import {
  sweepClosedPullRequests,
  type AppDatabase,
  type InstanceSettingsReader,
} from "persistence";
import type { Logger } from "logging";
import { readRetentionWindow } from "./retention-reading";
import { buildScheduledJobCrontab } from "./scheduled-job-crontab";

export const SWEEP_PULL_REQUESTS_TASK = "sweep-pull-requests";

/** Daily, off the hour and away from the audit sweep's minute. */
export const SWEEP_PULL_REQUESTS_CRONTAB = buildScheduledJobCrontab(
  "47 3 * * *",
  SWEEP_PULL_REQUESTS_TASK,
);

export interface SweepPullRequestsTaskDeps {
  readonly handle: AppDatabase;
  /** Where `retention.pullRequestDays` is read from, once per run. */
  readonly settings: InstanceSettingsReader;
  readonly log: Logger;
}

/** Graphile's `Task` shape; the cron payload is unused. */
export function createSweepPullRequestsTask(
  deps: SweepPullRequestsTaskDeps,
): () => Promise<void> {
  return async function sweepPullRequests(): Promise<void> {
    const days = await readRetentionWindow(
      deps.settings,
      deps.log,
      "pullRequestDays",
    );
    const deleted = await sweepClosedPullRequests(
      deps.handle,
      days,
      new Date(),
    );

    if (deleted > 0) {
      deps.log.info(
        `sweep-pull-requests: deleted ${deleted} pull requests past retention`,
      );
    }
  };
}
