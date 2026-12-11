// The Connections a run reads at its claim: every sealed row opened, so the
// provider's key reaches its adapter and every secret reaches the output
// secret guard. Only the worker opens a Connection.
import type { SealedConnection } from "persistence";
import { ConnectionStates } from "types/connections";
import { UNOPENABLE_ERRORS } from "./consts";
import { openSealedRow } from "./open";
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

  async function reportOnce(row: UnopenableConnection): Promise<void> {
    const key = `${row.id}:${row.reason}`;
    if (reported.has(key)) {
      return;
    }
    // A key in use that cannot be sent is no key in use: the tab says so.
    // Named once the mark lands, so a mark that throws is tried again.
    if (row.state === ConnectionStates.ACTIVE) {
      await options.store.markUnopenable(row.id, UNOPENABLE_ERRORS[row.reason]);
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

  async function openRow(
    row: SealedConnection,
  ): Promise<OpenedConnection | UnopenableConnection> {
    const opened = await openSealedRow(
      row,
      options.keyProvider,
      options.fileGenerator,
    );
    if (!opened.ok) {
      return refuseRow(row, opened.error);
    }
    return { id: row.id, type: row.type, state: row.state, ...opened.value };
  }

  /**
   * A row marked failing because some process could not open it, which this
   * process opens: its settings key is back, so its check is asked for and a
   * pass puts it back in use. A row its vendor refused is left to its own
   * check.
   */
  function requestChecksOfReopenedRows(
    reopened: readonly SealedConnection[],
  ): void {
    const { requestCheck } = options;
    if (requestCheck === undefined) {
      return;
    }
    for (const row of reopened) {
      const isSealFailure =
        row.state === ConnectionStates.FAILING &&
        row.lastCheckError === UNOPENABLE_ERRORS[UnopenableReasons.SEAL];
      if (isSealFailure) {
        requestCheck(row.type);
      }
    }
  }

  return {
    async read(): Promise<ConnectionsReading> {
      const rows = await options.store.listSealed();
      const opened: OpenedConnection[] = [];
      const openedRows: SealedConnection[] = [];
      const unopenable: UnopenableConnection[] = [];
      for (const row of rows) {
        const outcome = await openRow(row);
        if ("secret" in outcome) {
          opened.push(outcome);
          openedRows.push(row);
        } else {
          unopenable.push(outcome);
          await reportOnce(outcome);
        }
      }
      requestChecksOfReopenedRows(openedRows);
      return { opened, unopenable };
    },
    markFailing: (id, error) => options.store.markFailing(id, error),
  };
}
