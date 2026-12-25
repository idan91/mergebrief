// What `createDb` asks of node-postgres: the pool size the composition root
// passes, a bounded checkout wait and the statement each new connection runs
// first. `pg` is mocked, so no database is opened.
import { Pool, type ClientBase } from "pg";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createDb } from "../src/db/handle";

vi.mock("pg", () => ({
  Pool: vi.fn(function stubPool() {
    return { on: vi.fn() };
  }),
}));

const DSN = "postgres://app@127.0.0.1:5432/app";
const CHECKOUT_TIMEOUT_MS = 10_000;

/** Settles with the hook `createDb` gave the pool, as pg-pool waits for it. */
function runConnectHook(query: () => Promise<unknown>): Promise<void> {
  createDb(DSN);
  const hook = vi.mocked(Pool).mock.calls[0]?.[0]?.onConnect;
  return Promise.resolve(hook?.({ query } as unknown as ClientBase));
}

beforeEach(() => {
  vi.mocked(Pool).mockClear();
});

describe("createDb pool options", () => {
  it("sizes the pool and bounds the checkout wait", () => {
    createDb(DSN, { maxConnections: 4 });

    expect(vi.mocked(Pool).mock.calls[0]?.[0]).toEqual({
      connectionString: DSN,
      max: 4,
      connectionTimeoutMillis: CHECKOUT_TIMEOUT_MS,
      onConnect: expect.any(Function),
    });
  });

  it("leaves the pool size to node-postgres when none is given", () => {
    createDb(DSN);

    expect(vi.mocked(Pool).mock.calls[0]?.[0]).toMatchObject({
      max: undefined,
      connectionTimeoutMillis: CHECKOUT_TIMEOUT_MS,
    });
  });
});

describe("createDb connection setup", () => {
  it("turns JIT off with one statement per new connection", async () => {
    const query = vi.fn().mockResolvedValue(undefined);

    await runConnectHook(query);

    expect(query.mock.calls).toEqual([["set jit = off"]]);
  });

  it("fails the checkout when the connection drops during setup", async () => {
    const query = vi.fn().mockRejectedValue(new Error("connection dropped"));

    await expect(runConnectHook(query)).rejects.toThrow("connection dropped");
  });
});
