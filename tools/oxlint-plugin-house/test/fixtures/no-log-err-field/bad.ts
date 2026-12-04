import type { Logger, LogFields } from "logging";

export function reportFailure(log: Logger, error: Error): void {
  log.error("generate: failed", { evt: "job.fail", err: error });
  // prettier-ignore
  log.warn("provider: retrying", { "err": error });
  const fields: LogFields = { evt: "job.fail" };
  fields["err"] = error;
  log.child({ err: error }).error("generate: failed", fields);
}
