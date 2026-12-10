// The Connections a run reads at its claim: every sealed row opened, so the
// provider's key reaches its adapter and every secret reaches the output
// secret guard. Only the worker opens a Connection.
import { resolveConnectionHost } from "generators/generator-settings";
import { openConnectionSecret, type SealedConnection } from "persistence";
import {
  UnopenableReasons,
  type ConnectionSource,
  type ConnectionSourceOptions,
  type ConnectionsReading,
  type OpenedConnection,
  type UnopenableConnection,
  type UnopenableReason,
} from "./types";

export type {
  ConnectionSource,
  ConnectionsReading,
  OpenedConnection,
  UnopenableConnection,
} from "./types";
export { UnopenableReasons } from "./types";

function refuseRow(
  row: SealedConnection,
  reason: UnopenableReason,
): UnopenableConnection {
  return { id: row.id, type: row.type, state: row.state, reason };
}

export function createConnectionSource(
  options: ConnectionSourceOptions,
): ConnectionSource {
  // A row that does not open is the same row at every claim: named once.
  const reported = new Set<string>();

  function reportOnce(row: UnopenableConnection): void {
    const key = `${row.id}:${row.reason}`;
    if (reported.has(key)) {
      return;
    }
    reported.add(key);
    options.log.warn(
      "a Connection's secret does not open, so the output secret guard does not scan for it",
      {
        connectionType: row.type,
        connectionId: row.id,
        state: row.state,
        reason: row.reason,
      },
    );
  }

  /**
   * Opened under the host in effect now, never the row's column: a key saved
   * for another host must not be sent to this one.
   */
  async function openRow(
    row: SealedConnection,
  ): Promise<OpenedConnection | UnopenableConnection> {
    const host = resolveConnectionHost(row.type, options.fileGenerator);
    if (row.host !== host) {
      return refuseRow(row, UnopenableReasons.HOST_CHANGED);
    }
    const secret = await openConnectionSecret(options.keyProvider, {
      ...row,
      host,
    });
    if (!secret.ok) {
      return refuseRow(row, UnopenableReasons.SEAL);
    }
    return {
      id: row.id,
      type: row.type,
      state: row.state,
      secret: secret.value,
    };
  }

  return {
    async read(): Promise<ConnectionsReading> {
      const rows = await options.store.listSealed();
      const opened: OpenedConnection[] = [];
      const unopenable: UnopenableConnection[] = [];
      for (const row of rows) {
        const outcome = await openRow(row);
        if ("secret" in outcome) {
          opened.push(outcome);
        } else {
          unopenable.push(outcome);
          reportOnce(outcome);
        }
      }
      return { opened, unopenable };
    },
    markFailing: (id, error) => options.store.markFailing(id, error),
  };
}
