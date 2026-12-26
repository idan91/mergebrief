import { callbackify } from "node:util";
import { Pool, type PoolClient, type PoolConfig } from "pg";

/** node-postgres's own idle limit: up to here a connection is reused unasked. */
const TRUSTED_IDLE_MS = 10_000;

/** A healthy connection answers within a round trip. */
const ANSWER_TIMEOUT_MS = 1_000;

type ConnectCallback = (
  error: Error | undefined,
  client: PoolClient | undefined,
  done: (release?: boolean | Error) => void,
) => void;

async function answersInTime(client: PoolClient): Promise<boolean> {
  const check = { text: "select 1", query_timeout: ANSWER_TIMEOUT_MS };
  try {
    await client.query(check);
    return true;
  } catch {
    return false;
  }
}

/**
 * A pool that may keep connections idle for minutes. A link can drop without
 * either end hearing of it, and a query sent on one waits for many minutes, so
 * a connection idle past the trusted time answers a small query first. One
 * that stays silent takes every connection idle since before it along.
 */
export class CheckedPool extends Pool {
  readonly #releasedAt = new WeakMap<PoolClient, number>();
  #distrustedUntil = 0;

  constructor(config: PoolConfig) {
    super(config);
    this.on("release", (_error, client) => {
      this.#releasedAt.set(client, Date.now());
    });
  }

  override connect(): Promise<PoolClient>;
  override connect(callback: ConnectCallback): void;
  override connect(callback?: ConnectCallback): Promise<PoolClient> | void {
    if (callback === undefined) {
      return this.#checkOut();
    }
    const checkOut = callbackify(() => this.#checkOut());
    checkOut((error, client?: PoolClient) => {
      callback(error ?? undefined, client, (reason) => {
        client?.release(reason);
      });
    });
  }

  async #checkOut(): Promise<PoolClient> {
    const client = await super.connect();
    if (await this.#isUsable(client)) {
      return client;
    }
    client.release(true);
    return this.#checkOut();
  }

  async #isUsable(client: PoolClient): Promise<boolean> {
    const releasedAt = this.#releasedAt.get(client) ?? Date.now();
    if (Date.now() - releasedAt <= TRUSTED_IDLE_MS) {
      return true;
    }
    if (releasedAt <= this.#distrustedUntil) {
      return false;
    }
    const checkedAt = Date.now();
    const usable = await answersInTime(client);
    if (!usable) {
      this.#distrustedUntil = checkedAt;
    }
    return usable;
  }
}
