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
