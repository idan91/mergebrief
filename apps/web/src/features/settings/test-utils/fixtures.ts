import type { ConnectionEntry } from "../types";

/** A Connections row of one type in one state, the rest fixed. */
export function makeConnectionEntry(
  type: ConnectionEntry["type"],
  state: ConnectionEntry["state"],
): ConnectionEntry {
  return {
    id: `${type}-${state}`,
    type,
    host: "api.example",
    state,
    lastFour: "4f2a",
    setAt: "2026-12-10T09:00:00.000Z",
  };
}
