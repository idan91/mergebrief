import type { Logger } from "logging";

interface Reading {
  kind: string;
  error?: Error;
}

export function readHead(log: Logger, cause: Error): Reading {
  const failure = { ok: false, error: cause };
  const reading: Reading = { kind: "unread" };
  reading.error = cause;
  log.warn(`generate: head unread: ${String(failure.ok)}`);
  return { kind: "unread", error: cause };
}

export function reportEachDone(
  log: Logger,
  jobs: readonly string[],
  cause: Error,
): Record<string, unknown> {
  const details = { error: cause };
  const outcome = { error: cause };
  jobs.forEach((job) => {
    const details = { evt: "job.done", job };
    log.info("generate: done", details);
  });
  jobs
    .map((job) => ({ job }))
    .forEach((outcome) => {
      log.info("generate: done", outcome);
    });
  return { details, outcome };
}
