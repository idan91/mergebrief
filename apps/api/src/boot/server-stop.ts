import type { ServerType } from "@hono/node-server";
import {
  Server as HttpServer,
  type IncomingMessage,
  type ServerResponse,
} from "node:http";

/** The shortest limit Node applies: it reads 0 as no limit at all. */
const STOPPING_KEEP_ALIVE_MS = 1;

export type ServerStop = () => Promise<void>;

function closeAfterResponse(
  _request: IncomingMessage,
  response: ServerResponse,
): void {
  response.shouldKeepAlive = false;
}

/**
 * The returned stop takes no new connection, lets every request in flight
 * finish and closes each connection as its last answer is sent. It shortens
 * the idle limit instead of sweeping with `closeIdleConnections`, which cuts
 * an answer the client is still reading.
 */
export function prepareServerStop(server: ServerType): ServerStop {
  const openResponses = new Set<ServerResponse>();
  if (server instanceof HttpServer) {
    server.prependListener("request", (_request, response) => {
      openResponses.add(response);
      response.once("close", () => openResponses.delete(response));
    });
  }

  return () => {
    if (server instanceof HttpServer) {
      server.keepAliveTimeout = STOPPING_KEEP_ALIVE_MS;
      server.keepAliveTimeoutBuffer = 0;
      server.prependListener("request", closeAfterResponse);
    }
    for (const response of openResponses) {
      response.shouldKeepAlive = false;
    }

    return new Promise((resolve) => {
      server.close(() => resolve());
    });
  };
}
