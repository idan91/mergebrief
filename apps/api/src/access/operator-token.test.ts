import { OperatorTokenReads } from "github";
import type { Logger } from "logging";
import {
  createConnectionStore,
  createEnvKeyProvider,
  isReviewerId,
  type ReviewerId,
} from "persistence";
import { seedConnection } from "persistence/testing";
import { ConnectionStates, ConnectionTypes } from "types/connections";
import { describe, expect, it, vi } from "vitest";
import { KEY_REF, createKeyProvider } from "../../test/fixtures";
import { registerSharedPglite } from "../../test/shared-pglite";
import {
  checkFallbackTokenKey,
  createOperatorTokenSource,
} from "./operator-token";

const harness = registerSharedPglite();
const TOKEN = "github_pat_fallback-0123456789abcdef";

function requireReviewerId(value: bigint): ReviewerId {
  if (!isReviewerId(value)) {
    throw new Error("fixture reviewer id failed its guard");
  }
  return value;
}

const OWNER = requireReviewerId(4141n);
const SOMEONE_ELSE = requireReviewerId(4242n);

function makeLog() {
  const log = {
    error: vi.fn(),
    warn: vi.fn(),
    info: vi.fn(),
    debug: vi.fn(),
    child: (): Logger => log,
  };
  return log;
}

function readLogged(log: ReturnType<typeof makeLog>): string {
  const calls = [log.error, log.warn, log.info, log.debug].flatMap(
    (method) => method.mock.calls,
  );
  return JSON.stringify(calls);
}

async function seedToken(ownerId: ReviewerId | undefined) {
  const keyProvider = createKeyProvider();
  await seedConnection(harness.handle, {
    type: ConnectionTypes.GITHUB,
    state: ConnectionStates.ACTIVE,
    secret: TOKEN,
    host: "https://api.github.com",
    keyProvider,
    keyRef: KEY_REF,
    ownerId,
  });
  return keyProvider;
}

function buildSource(keyProvider = createKeyProvider()) {
  const log = makeLog();
  const store = createConnectionStore(harness.handle);
  return {
    log,
    source: createOperatorTokenSource({ store, keyProvider, log }),
  };
}

describe("the api's URL fallback token", () => {
  it("opens the token for the account that owns it", async () => {
    const { source } = buildSource(await seedToken(OWNER));

    expect(await source.openFor(OWNER)).toEqual({
      kind: OperatorTokenReads.OWNED,
      token: TOKEN,
    });
  });

  it("serves another account nothing", async () => {
    const { source } = buildSource(await seedToken(OWNER));

    expect(await source.openFor(SOMEONE_ELSE)).toEqual({
      kind: OperatorTokenReads.NOT_SERVED,
    });
  });

  it("says the owner is pending before the token's check ran", async () => {
    const { source } = buildSource(await seedToken(undefined));

    expect(await source.openFor(OWNER)).toEqual({
      kind: OperatorTokenReads.OWNER_PENDING,
    });
  });

  it("serves nobody without the settings key, naming the key ref", async () => {
    await seedToken(OWNER);
    const { source, log } = buildSource(createEnvKeyProvider({}));

    expect(await source.openFor(OWNER)).toEqual({
      kind: OperatorTokenReads.NOT_SERVED,
    });
    expect(log.warn).toHaveBeenCalledTimes(1);
    expect(log.warn.mock.calls[0]?.[1]).toMatchObject({ keyRef: KEY_REF });
    expect(readLogged(log)).not.toContain(TOKEN);
  });
});

describe("the boot check of the token's settings key", () => {
  it("logs an error when the key the token is sealed under is unset", async () => {
    await seedToken(OWNER);
    const log = makeLog();
    const store = createConnectionStore(harness.handle);

    await checkFallbackTokenKey({
      store,
      keyProvider: createEnvKeyProvider({}),
      log,
    });

    expect(log.error).toHaveBeenCalledTimes(1);
    expect(log.error.mock.calls[0]?.[0]).toContain(KEY_REF);
  });

  it.each([
    { name: "the key resolves", seeds: true },
    { name: "no token is in use", seeds: false },
  ])("stays silent when $name", async ({ seeds }) => {
    const keyProvider = seeds ? await seedToken(OWNER) : createKeyProvider();
    const log = makeLog();
    const store = createConnectionStore(harness.handle);

    await checkFallbackTokenKey({ store, keyProvider, log });

    expect(log.error).not.toHaveBeenCalled();
  });
});
