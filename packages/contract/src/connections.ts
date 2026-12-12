// The Connections an Operator sees: the secrets the Instance holds for
// outside services. A Connection is write-only: no response carries a
// secret, a sealed secret or the name of the key that sealed it.
import type { ConnectionState, ConnectionType } from "types/connections";

export interface ConnectionView {
  /** The id of this saved secret; every save makes a new one. */
  readonly id: string;
  readonly type: ConnectionType;
  /** Where the Instance sends the secret. */
  readonly host: string;
  readonly state: ConnectionState;
  /** The secret's last four characters; empty for a secret too short to show them. */
  readonly lastFour: string;
  /** The GitHub user id of the Operator who saved it, in decimal. Absent for a secret the Instance stored itself. */
  readonly setBy?: string;
  /** ISO 8601. */
  readonly setAt: string;
  /** ISO 8601. Absent until the secret's first check. */
  readonly lastCheckAt?: string;
  /** The service's own words for why the last check failed. Absent when it passed or has not run. */
  readonly lastCheckError?: string;
  /** ISO 8601. Present only on a `retired` Connection. */
  readonly retiredAt?: string;
}

/** What `read-connections` answers: every saved secret's row, by type, then by when it was saved. */
export interface ConnectionsView {
  readonly connections: readonly ConnectionView[];
}
