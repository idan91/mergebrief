import { callbackify } from "node:util";
import { Pool, type PoolClient, type PoolConfig } from "pg";

/** node-postgres's own idle limit: up to here a connection is reused unasked. */
export const TRUSTED_IDLE_MS = 10_000;

/** A healthy connection answers within a round trip. */
const ANSWER_TIMEOUT_MS = 1_000;

/**
 * How many connections outlive the trusted time. The rest close at it, so on a
 * server with few connections a busy worker or a second API finds room.
 */
const MAX_KEPT_CONNECTIONS = 3;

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
  readonly #connectTimeoutMs: number;
  #distrustedUntil = 0;

  constructor(config: PoolConfig) {
    super(config);
    const { idleTimeoutMillis } = this.options;
    this.#connectTimeoutMs = config.connectionTimeoutMillis ?? 0;
    this.on("release", (_error, client) => {
      this.#releasedAt.set(client, Date.now());
      const isKept = this.idleCount < MAX_KEPT_CONNECTIONS;
      // pg-pool reads this right after the event, for this client's idle timer.
      this.options.idleTimeoutMillis = isKept
        ? idleTimeoutMillis
        : TRUSTED_IDLE_MS;
    });
  }

  override connect(): Promise<PoolClient>;
  override connect(callback: ConnectCallback): void;
  override connect(callback?: ConnectCallback): Promise<PoolClient> | void {
    if (callback === undefined) {
      return this.#checkOut(ANSWER_TIMEOUT_MS);
    }
    this.#limitWait(ANSWER_TIMEOUT_MS);
    super.connect((error, client, done) => {
      if (client === undefined || this.#isTrusted(client)) {
        callback(error, client, done);
        return;
      }
      const check = callbackify(() => this.#replaceIfDead(client));
      check((failure, usable?: PoolClient) => {
        callback(failure ?? undefined, usable, (reason) => {
          usable?.release(reason);
        });
      });
    });
  }

  /**
   * Behind a full pool a caller also waits for the others' checks, so its
   * first try may take one check longer. After a check of its own it may not.
   */
  #limitWait(extraMs: number): void {
    this.options.connectionTimeoutMillis = this.#connectTimeoutMs + extraMs;
  }

  async #checkOut(extraWaitMs: number): Promise<PoolClient> {
    this.#limitWait(extraWaitMs);
    const client = await super.connect();
    return this.#isTrusted(client) ? client : this.#replaceIfDead(client);
  }

  #isTrusted(client: PoolClient): boolean {
    const releasedAt = this.#releasedAt.get(client);
    return (
      releasedAt === undefined || Date.now() - releasedAt <= TRUSTED_IDLE_MS
    );
  }

  async #replaceIfDead(client: PoolClient): Promise<PoolClient> {
    if (await this.#isAlive(client)) {
      return client;
    }
    client.release(true);
    return this.#checkOut(0);
  }

  async #isAlive(client: PoolClient): Promise<boolean> {
    const releasedAt = this.#releasedAt.get(client) ?? 0;
    if (releasedAt <= this.#distrustedUntil) {
      return false;
    }
    const checkedAt = Date.now();
    const answered = await answersInTime(client);
    if (!answered) {
      this.#distrustedUntil = checkedAt;
    }
    return answered;
  }
}
