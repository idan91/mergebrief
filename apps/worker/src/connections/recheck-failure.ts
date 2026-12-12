// The line the worker logs when asking for a Connection's check fails: the
// type named, the error as a structured `err`. The error is the queue's, not
// a provider's answer, so it may ride the line whole.
import type { Logger } from "logging";
import { ConnectionTypes, type ConnectionType } from "types/connections";

export function createRecheckFailureLog(
  log: Pick<Logger, "warn">,
): (error: unknown, type: ConnectionType) => void {
  return (error, type) => {
    const what =
      type === ConnectionTypes.GITHUB
        ? "the URL fallback token's check"
        : `the ${type} Connection's check`;
    log.warn(`asking for ${what} failed; a later job asks again`, {
      connectionType: type,
      err: error,
    });
  };
}
