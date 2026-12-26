/** Long enough to wait behind a queue of briefs. A reviewer's estimate lasts five minutes. */
export const AUTOMATIC_VALID_MS = 3_600_000;

/**
 * The queued job of an attempt the run writes itself waits this long. The run
 * sends the attempt within seconds, so the job finds work only after a worker
 * that died before that.
 */
export const FALLBACK_JOB_DELAY_SECONDS = 180;
