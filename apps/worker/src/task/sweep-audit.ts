// The `sweep-audit` task: audit retention on graphile's cron. Instance-wide,
// not ctx-bound: the window is an Instance setting, read once when the task
// starts. Unset retention keeps everything; the task still runs and deletes
// nothing, so an upgrade never starts erasing an adopter's history on its own.
import {
  sweepAuditLog,
  type AppDatabase,
  type InstanceSettingsReader,
} from "persistence";
import type { Logger } from "logging";
import { readRetentionWindow } from "./retention-reading";
import { buildScheduledJobCrontab } from "./scheduled-job-crontab";

/** The registered task name; the crontab line below names the same string. */
export const SWEEP_AUDIT_TASK = "sweep-audit";

/**
 * Daily, off the hour: the odd minute keeps it out of the crowd of external
 * cron jobs that fire exactly at 03:00.
 */
export const SWEEP_AUDIT_CRONTAB = buildScheduledJobCrontab(
  "17 3 * * *",
  SWEEP_AUDIT_TASK,
);

export interface SweepAuditTaskDeps {
  readonly handle: AppDatabase;
  /** Where `retention.auditDays` is read from, once per run. */
  readonly settings: InstanceSettingsReader;
  readonly log: Logger;
}

/**
 * Build the audit-retention sweep task. The returned function is graphile's
 * `Task` shape (the cron payload is unused); tests call it directly.
 */
export function createSweepAuditTask(
  deps: SweepAuditTaskDeps,
): () => Promise<void> {
  return async function sweepAudit(): Promise<void> {
    const days = await readRetentionWindow(
      deps.settings,
      deps.log,
      "auditDays",
    );
    const deleted = await sweepAuditLog(deps.handle, days, new Date());
    if (deleted > 0) {
      deps.log.info(`sweep-audit: erased ${deleted} audit rows past retention`);
    }
  };
}
