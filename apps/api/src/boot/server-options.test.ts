import { serve, type ServerType } from "@hono/node-server";
import type { AddressInfo, Socket } from "node:net";
import { afterEach, describe, expect, it, vi } from "vitest";

import { API_SERVER_OPTIONS } from "./server-options";

const MS_PER_SECOND = 1_000;
/** Longer than any stall of the web process's event loop seen under load. */
const WORST_WEB_STALL_MS = 30_000;

let server: ServerType | undefined;

function listen(accepted: Socket[]): Promise<number> {
  return new Promise((resolve) => {
    const started = serve(
      {
        fetch: () => new Response("ok"),
        hostname: "127.0.0.1",
        port: 0,
        serverOptions: API_SERVER_OPTIONS,
      },
      (info: AddressInfo) => resolve(info.port),
    );
    started.on("connection", (socket: Socket) => accepted.push(socket));
    server = started;
  });
}

function readAnnouncedMs(response: Response): number {
  const header = response.headers.get("keep-alive") ?? "";
  const seconds = /timeout=(\d+)/.exec(header)?.[1];
  return Number(seconds) * MS_PER_SECOND;
}

afterEach(() => {
  server?.close();
  server = undefined;
});

describe("API_SERVER_OPTIONS", () => {
  it("holds an idle connection well past the limit it announces", async () => {
    const accepted: Socket[] = [];
    const port = await listen(accepted);

    const response = await fetch(`http://127.0.0.1:${port}/`);
    await response.text();

    const announcedMs = readAnnouncedMs(response);
    expect(announcedMs).toBeGreaterThan(0);
    expect(accepted).toHaveLength(1);
    await vi.waitFor(() => {
      expect(accepted[0]?.timeout).toBeGreaterThan(
        announcedMs + WORST_WEB_STALL_MS,
      );
    });
  });
});
