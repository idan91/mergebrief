import { serve, type ServerType } from "@hono/node-server";
import { connect, type AddressInfo, type Socket } from "node:net";
import { setTimeout as delay } from "node:timers/promises";
import { afterEach, describe, expect, it } from "vitest";

import { API_SERVER_OPTIONS } from "./server-options";
import { prepareServerStop, type ServerStop } from "./server-stop";

/** Well under Docker's 10 seconds, and under the 5 seconds a connection is announced for. */
const PROMPT_STOP_MS = 2_000;
const SLOW_READER_PAUSE_MS = 600;
const LARGE_BODY_BYTES = 16 * 1024 * 1024;
const HEADERS_END = "\r\n\r\n";

interface RunningApi {
  readonly server: ServerType;
  readonly stop: ServerStop;
  readonly port: number;
}

interface HeldSocket {
  readonly socket: Socket;
  readonly received: Buffer[];
}

let running: RunningApi | undefined;
let client: Socket | undefined;

function startApi(
  fetch: () => Response | Promise<Response>,
): Promise<RunningApi> {
  return new Promise((resolve) => {
    const server = serve(
      {
        fetch,
        hostname: "127.0.0.1",
        port: 0,
        serverOptions: API_SERVER_OPTIONS,
      },
      (info: AddressInfo) => {
        running = { server, stop, port: info.port };
        resolve(running);
      },
    );
    const stop = prepareServerStop(server);
  });
}

/** A client that never closes its side of the connection. */
function sendFromHeldSocket(port: number): HeldSocket {
  const socket = connect({ port, host: "127.0.0.1", allowHalfOpen: true });
  const received: Buffer[] = [];
  socket.on("data", (chunk: Buffer) => received.push(chunk));
  socket.write("GET / HTTP/1.1\r\nHost: localhost\r\n\r\n");
  client = socket;
  return { socket, received };
}

async function measureStop(stopping: Promise<void>): Promise<string> {
  const late = delay(PROMPT_STOP_MS, "still open", { ref: false });
  return Promise.race([stopping.then(() => "stopped"), late]);
}

afterEach(() => {
  client?.destroy();
  running?.server.close();
  client = undefined;
  running = undefined;
});

describe("prepareServerStop", () => {
  it("finishes the request in flight, then closes its connection", async () => {
    const arrived = Promise.withResolvers<void>();
    const held = Promise.withResolvers<void>();
    const { port, stop } = await startApi(async () => {
      arrived.resolve();
      await held.promise;
      return new Response("saved");
    });
    const { received } = sendFromHeldSocket(port);
    await arrived.promise;

    const stopping = stop();
    held.resolve();

    expect(await measureStop(stopping)).toBe("stopped");
    await expect
      .poll(() => Buffer.concat(received).toString())
      .toMatch(/^HTTP\/1\.1 200[\s\S]*connection: close[\s\S]*saved/i);
  });

  it("closes a connection whose answer had started before the stop", async () => {
    let body: ReadableStreamDefaultController<Uint8Array> | undefined;
    const { port, stop } = await startApi(() => {
      const stream = new ReadableStream<Uint8Array>({
        start(controller) {
          body = controller;
          controller.enqueue(Buffer.from("first"));
        },
      });
      return new Response(stream);
    });
    const { received } = sendFromHeldSocket(port);
    await expect
      .poll(() => Buffer.concat(received).toString())
      .toContain("first");

    const stopping = stop();
    body?.enqueue(Buffer.from("last"));
    body?.close();

    expect(await measureStop(stopping)).toBe("stopped");
    await expect
      .poll(() => Buffer.concat(received).toString())
      .toContain("last");
  });

  it("sends the whole of an answer to a slow reader", async () => {
    const arrived = Promise.withResolvers<void>();
    const held = Promise.withResolvers<void>();
    const { port, stop } = await startApi(async () => {
      arrived.resolve();
      await held.promise;
      return new Response(new Uint8Array(LARGE_BODY_BYTES));
    });
    const { socket, received } = sendFromHeldSocket(port);
    await arrived.promise;
    socket.pause();

    const stopping = stop();
    held.resolve();
    await delay(SLOW_READER_PAUSE_MS);
    socket.resume();

    expect(await measureStop(stopping)).toBe("stopped");
    await expect
      .poll(() => {
        const reply = Buffer.concat(received);
        return reply.length - reply.indexOf(HEADERS_END) - HEADERS_END.length;
      })
      .toBe(LARGE_BODY_BYTES);
  });
});
