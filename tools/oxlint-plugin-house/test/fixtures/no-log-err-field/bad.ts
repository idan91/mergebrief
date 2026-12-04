import type { Logger, LogFields } from "logging";

export function reportFailure(log: Logger, error: Error, err: Error): void {
  log.error("generate: failed", { evt: "job.fail", err: error });
  // prettier-ignore
  log.warn("provider: retrying", { "err": error });
  log.warn("generate: entry sync failed", { error: err });
  log.info("generate: failed", { err, error });
  const fields: LogFields = { evt: "job.fail", error };
  fields["err"] = error;
  fields.error = error;
  log.child({ err: error }).debug("generate: failed", fields);
}

export function reportBuiltFields(log: Logger, cause: Error): void {
  const extra = { evt: "provider.error", err: cause };
  log.error("provider: failed", extra);
  const spread = { error: cause };
  log.warn("provider: retrying", { ...spread, attempt: 2 });
  const later = { evt: "job.fail" };
  later.err = cause;
  setTimeout(() => log.error("generate: failed", later), 0);
}

export function reportRawLevels(
  raw: { fatal: Logger["error"]; trace: Logger["debug"] },
  error: Error,
): void {
  raw.fatal("generate: failed", { err: error });
  raw.trace("generate: failed", { error });
}

export function buildFailFields(error: Error): LogFields {
  return { evt: "job.fail", err: error };
}

export const buildRetryFields = (error: Error): LogFields => ({ error });
