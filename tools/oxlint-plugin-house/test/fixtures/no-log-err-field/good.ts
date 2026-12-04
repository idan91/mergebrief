import type { Logger, LogFields } from "logging";

interface UnreadHead {
  error: string;
}

export function reportFailure(
  log: Logger,
  error: Error,
  head: UnreadHead,
): void {
  const fields: LogFields = { evt: "job.fail", permanent: true };
  log.error(`generate: failed: ${error.message}`, fields);
  log.warn("generate: head unread", { error: head.error });
  log.warn("generate: entry sync failed", { error: error.message });
  const message = error.message;
  log.warn("generate: the stored parts could not be deleted", {
    error: message,
  });
  const failureReason = String(error.cause);
  log.warn("generate: retrying", { error: failureReason });
  log.warn("generate: timed out", { error: "timeout" });
  log.warn("generate: refused", { error: `refused: ${error.name}` });
  fields.error = message;
}

export function reportDone(log: Logger, failures: Error[]): void {
  const summary = { evt: "job.done" };
  const firstCause = failures.map((failure) => {
    const summary = { error: failure };
    return summary.error;
  })[0];
  log.info(`generate: done: ${firstCause?.message ?? "clean"}`, summary);
}
