import { redactSecrets } from "generators";
import { readMessageLines } from "logging";
import { maskSecrets } from "../../task/generate/logic/output-secret";
import type { ActiveGenerator, FollowConnectionDeps } from "../types";

export type MarkFailingDeps = Pick<
  FollowConnectionDeps,
  "type" | "connections" | "log"
>;
export type RefusedConnection = Pick<
  ActiveGenerator,
  "connectionId" | "secrets"
>;

/**
 * Stores the refusal redacted and with every opened secret masked. A store
 * failure only warns: the run still ends on the provider's refusal.
 */
export async function markConnectionFailing(
  deps: MarkFailingDeps,
  refused: RefusedConnection,
  refusal: string,
): Promise<void> {
  const text = maskSecrets(redactSecrets(refusal), refused.secrets);
  const fields = {
    connectionType: deps.type,
    connectionId: refused.connectionId,
  };
  try {
    await deps.connections.markFailing(refused.connectionId, text);
    deps.log.warn(
      "the provider refused a Connection's key, so the Connection is marked failing",
      fields,
    );
  } catch (error) {
    const reason = maskSecrets(readMessageLines(error), refused.secrets);
    deps.log.warn(
      "run settings: could not mark a Connection failing after the provider refused its key",
      { ...fields, error: reason },
    );
  }
}
