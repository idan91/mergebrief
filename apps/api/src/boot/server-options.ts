import type { ServerOptions } from "node:http";

/**
 * How long the API holds an idle connection past the limit it announces. The
 * web process keeps to that limit by its own clock, which starts late when its
 * event loop stalls, and a request sent as the API closes is lost: the reader
 * gets a 503. So the API must never be the first to close.
 */
const IDLE_CONNECTION_GRACE_MS = 60_000;

export const API_SERVER_OPTIONS: ServerOptions = {
  keepAliveTimeoutBuffer: IDLE_CONNECTION_GRACE_MS,
};
