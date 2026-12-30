// A transaction whose `begin` fails must not cost the pool its connection.
// PGlite has no pool and no network, so this runs only against
// MERGEBRIEF_TEST_POSTGRES_URL: skipped locally when unset, red under CI.
import { once } from "node:events";
import { connect, createServer, type AddressInfo, type Socket } from "node:net";
import { sql } from "drizzle-orm";
import { Client } from "pg";
import { afterEach, describe, expect, it } from "vitest";
import {
  closeDb,
  createDb,
  internal,
  type AppDatabase,
} from "../src/db/handle";
import { readTestPostgresUrl } from "../src/testing";

const databaseUrl = readTestPostgresUrl(process.env);
const POSTGRES_PORT = 5432;

/** Decides what becomes of a `begin`: `forward` sends it on to Postgres. */
type BeginFault = (near: Socket, forward: () => void) => void;

interface Link {
  readonly url: string;
  close(): void;
}

function cutConnection(near: Socket): void {
  near.resetAndDestroy();
}

/** A TCP link to Postgres that hands every `begin` to `onBegin`. */
async function openLink(target: string, onBegin: BeginFault): Promise<Link> {
  const { hostname, port } = new URL(target);
  const server = createServer((near) => {
    const far = connect(Number(port || POSTGRES_PORT), hostname);
    near.on("error", () => undefined);
    far.on("error", () => undefined);
    near.on("close", () => far.destroy());
    far.pipe(near);
    near.on("data", (chunk) => {
      if (chunk.includes("begin")) {
        onBegin(near, () => far.write(chunk));
        return;
      }
      far.write(chunk);
    });
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address() as AddressInfo;
  const url = new URL(target);
  url.host = `127.0.0.1:${address.port}`;
  return { url: url.toString(), close: () => server.close() };
}

describe.skipIf(databaseUrl === undefined)("failed begin", () => {
  const url = databaseUrl ?? "";
  const closers: (() => Promise<void> | void)[] = [];

  async function openPool(
    maxConnections: number,
    onBegin: BeginFault,
  ): Promise<AppDatabase> {
    const link = await openLink(url, onBegin);
    const handle = createDb(link.url, { maxConnections });
    closers.push(() => closeDb(handle), link.close);
    return handle;
  }

  async function readBackendPid(handle: AppDatabase): Promise<number> {
    const result = await internal(handle).execute<{ pid: number }>(
      sql`select pg_backend_pid() as pid`,
    );
    return (result as unknown as { rows: { pid: number }[] }).rows[0]!.pid;
  }

  function runEmptyTransaction(handle: AppDatabase): Promise<void> {
    return internal(handle).transaction(async () => undefined);
  }

  afterEach(async () => {
    for (const close of closers.splice(0)) {
      await close();
    }
  });

  it("leaves the pool able to read after every connection was cut", async () => {
    const maxConnections = 2;
    const handle = await openPool(maxConnections, cutConnection);

    for (let cut = 0; cut < maxConnections; cut++) {
      await expect(runEmptyTransaction(handle)).rejects.toThrow("begin");
    }

    expect(await readBackendPid(handle)).toBeGreaterThan(0);
  });

  it("gives a waiting caller a new connection, not the ended one", async () => {
    const admin = new Client({ connectionString: url });
    await admin.connect();
    closers.push(() => admin.end());
    let endedPid = 0;
    const handle = await openPool(1, (_near, forward) => {
      admin
        .query("select pg_terminate_backend($1)", [endedPid])
        .then(forward, forward);
    });
    endedPid = await readBackendPid(handle);

    const [failed, waiting] = await Promise.allSettled([
      runEmptyTransaction(handle),
      readBackendPid(handle),
    ]);

    expect(failed).toMatchObject({ status: "rejected" });
    expect(waiting).toMatchObject({ status: "fulfilled" });
    expect(waiting).not.toMatchObject({ value: endedPid });
  });
});
