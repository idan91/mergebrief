import type { ValueOf } from "types/utils";

/** The audit row's `setting` for every Connection write. */
export const CONNECTIONS_SETTING_KEY = "connections";

/** The audit row's target class for a Connection write. */
export const CONNECTION_TARGET = "connection";

/** What a Connection write did, as the audit row's `change` records it. */
export const ConnectionChanges = {
  /** A secret saved for a type that had none in use. */
  CONNECTED: "connected",
  /** A secret saved for a type that had one in use. */
  REPLACED: "replaced",
  REMOVED: "removed",
} as const;
export type ConnectionChange = ValueOf<typeof ConnectionChanges>;
