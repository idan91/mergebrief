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

/** How long a secret `save-connection` takes may be, counted after trimming. */
export const ConnectionSecretBounds = {
  MIN_LENGTH: 16,
  MAX_LENGTH: 512,
} as const;

// A space, a tab, a line break or any other control character.
const WHITESPACE_OR_CONTROL = /[\s\p{Cc}]/u;

/** `save-connection`: the secret, sent once. No response answers it back. */
export interface SaveConnectionBody {
  readonly secret: string;
}

/**
 * The secret as it is stored: trimmed, or `undefined` for one the save
 * refuses with `connection-secret-invalid`. A key is one run of 16 to 512
 * characters; a space or a line break inside it is a paste gone wrong. The
 * page runs the same check before it sends.
 */
export function parseConnectionSecret(raw: string): string | undefined {
  const secret = raw.trim();
  const isLengthAllowed =
    secret.length >= ConnectionSecretBounds.MIN_LENGTH &&
    secret.length <= ConnectionSecretBounds.MAX_LENGTH;
  if (!isLengthAllowed || WHITESPACE_OR_CONTROL.test(secret)) {
    return undefined;
  }
  return secret;
}
