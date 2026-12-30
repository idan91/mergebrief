import { JobKeyModes, JobPriorities, type JobPriority } from "persistence";

/**
 * A process that slept wakes with every missed run due at once, and graphile
 * queues each of them. The key leaves one waiting job per task however long
 * the sleep was.
 */
export function buildScheduledJobCrontab(
  schedule: string,
  task: string,
  priority: JobPriority = JobPriorities.SCHEDULED,
): string {
  const options = new URLSearchParams({
    jobKey: task,
    jobKeyMode: JobKeyModes.REPLACE,
    priority: String(priority),
  });
  return `${schedule} ${task} ?${options.toString()}`;
}
