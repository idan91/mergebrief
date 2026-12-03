import type { Logger, LogFields } from "logging";

export function reportFailure(log: Logger, error: Error): void {
  const fields: LogFields = { evt: "job.fail", permanent: true };
  log.error(`generate: failed: ${error.message}`, fields);
  log.warn("generate: entry sync failed", { error: error.message });
}
