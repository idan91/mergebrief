import type { ConnectionType } from "types/connections";
import { CONNECTION_RECHECK_MIN_INTERVAL_MS } from "./consts";
import type { ConnectionRecheck, ConnectionRecheckDeps } from "./types";

/**
 * Asks for a Connection's check again from a request or a job, without
 * waiting on it: at most once per `CONNECTION_RECHECK_MIN_INTERVAL_MS` for
 * each type in this process, so a polled route or a run of failing reads
 * opens no transaction each time. The store takes nothing too soon after
 * the last check, nor while one waits. Only the time of each type's last
 * ask is kept, never anything of a secret.
 */
export function createConnectionRecheck(
  deps: ConnectionRecheckDeps,
): ConnectionRecheck {
  const now = deps.now ?? (() => new Date());
  const lastAskedMs = new Map<ConnectionType, number>();
  return (type) => {
    const asked = now();
    const lastMs = lastAskedMs.get(type);
    const isTooSoon =
      lastMs !== undefined &&
      asked.getTime() - lastMs < CONNECTION_RECHECK_MIN_INTERVAL_MS;
    if (isTooSoon) {
      return;
    }
    lastAskedMs.set(type, asked.getTime());
    deps.store.requestRecheck(type, asked).catch((error: unknown) => {
      deps.onFailure(error, type);
    });
  };
}
