// What `createDb` asks of node-postgres: the pool size and idle time the
// composition root passes and a bounded checkout wait. `pg` is mocked, so no database is opened.
import { Pool } from "pg";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { CheckedPool } from "../src/db/checked-pool";
import { createDb } from "../src/db/handle";

vi.mock("pg", () => ({
  Pool: vi.fn(function stubPool() {
    return { on: vi.fn() };
  }),
}));

vi.mock("../src/db/checked-pool", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  CheckedPool: vi.fn(function stubCheckedPool() {
    return { on: vi.fn() };
  }),
}));

const DSN = "postgres://app@127.0.0.1:5432/app";
const CHECKOUT_TIMEOUT_MS = 10_000;
const IDLE_TIMEOUT_MS = 180_000;
const TRUSTED_IDLE_MS = 10_000;

beforeEach(() => {
  vi.mocked(Pool).mockClear();
  vi.mocked(CheckedPool).mockClear();
});

describe("createDb pool options", () => {
  it("sizes the pool, keeps idle connections and bounds the checkout wait", () => {
    createDb(DSN, { maxConnections: 4, idleTimeoutMs: IDLE_TIMEOUT_MS });

    expect(vi.mocked(CheckedPool).mock.calls[0]?.[0]).toEqual({
      connectionString: DSN,
      max: 4,
      connectionTimeoutMillis: CHECKOUT_TIMEOUT_MS,
      idleTimeoutMillis: IDLE_TIMEOUT_MS,
    });
  });

  it("leaves the pool size and idle time to node-postgres when none is given", () => {
    createDb(DSN);

    expect(vi.mocked(Pool).mock.calls[0]?.[0]).toMatchObject({
      max: undefined,
      idleTimeoutMillis: undefined,
      connectionTimeoutMillis: CHECKOUT_TIMEOUT_MS,
    });
  });

  it.each([{}, { idleTimeoutMs: 1_000 }, { idleTimeoutMs: TRUSTED_IDLE_MS }])(
    "opens node-postgres's own pool for %o",
    (options) => {
      createDb(DSN, options);

      expect(Pool).toHaveBeenCalledTimes(1);
      expect(CheckedPool).not.toHaveBeenCalled();
    },
  );

  it("checks connections only in a pool that keeps them longer", () => {
    createDb(DSN, { idleTimeoutMs: TRUSTED_IDLE_MS + 1 });

    expect(CheckedPool).toHaveBeenCalledTimes(1);
    expect(Pool).not.toHaveBeenCalled();
  });
});
