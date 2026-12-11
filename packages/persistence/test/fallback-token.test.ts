// The URL fallback token's Connection: the one secret the api opens. The
// opener refuses every other type's row, and the token opens only for the
// GitHub account its check found.
import { randomUUID } from "node:crypto";
import {
  ConnectionStates,
  ConnectionTypes,
  type ConnectionState,
  type ConnectionType,
} from "types/connections";
import { describe, expect, it, vi } from "vitest";
import { createEnvKeyProvider } from "../src/auth/crypto";
import { createConnectionStore } from "../src/stores/connections";
import { CONNECTION_RECHECK_MIN_INTERVAL_MS } from "../src/stores/connections/consts";
import {
  createFallbackTokenRecheck,
  openFallbackTokenFor,
  openGitHubFallbackToken,
} from "../src/stores/connections/fallback-token";
import { sealConnectionSecret } from "../src/stores/connections/seal";
import {
  FallbackTokenOpenings,
  FallbackTokenRefusals,
  RecheckOutcomes,
  type FallbackTokenRow,
  type RecheckRequest,
  type SealedConnection,
} from "../src/stores/connections/types";
import { seedConnection } from "../src/testing";
import { isConnectionId, isReviewerId } from "../src/types";
import {
  TEST_KEY_PROVIDER,
  TEST_KEY_REF,
  brandWith,
  registerSharedPglite,
} from "./helpers";

const shared = registerSharedPglite();

const TOKEN = "github_pat_not-a-real-token-0123456789abcdef";
const OWNER = brandWith(isReviewerId, 5151n);
const SOMEONE_ELSE = brandWith(isReviewerId, 6262n);
const GITHUB_HOST = "https://api.github.com";

const OTHER_TYPES = Object.values(ConnectionTypes).filter(
  (type) => type !== ConnectionTypes.GITHUB,
);

async function sealRow(type: ConnectionType): Promise<SealedConnection> {
  const id = brandWith(isConnectionId, randomUUID());
  const sealed = await sealConnectionSecret(
    TEST_KEY_PROVIDER,
    TEST_KEY_REF,
    TOKEN,
    { id, type, host: GITHUB_HOST },
  );
  if (!sealed.ok) {
    throw new Error(`setup: seal failed (${sealed.error.code})`);
  }
  return {
    id,
    type,
    host: GITHUB_HOST,
    state: ConnectionStates.ACTIVE,
    keyRef: TEST_KEY_REF,
    sealedSecret: sealed.value,
  };
}

async function makeTokenRow(
  ownerId: FallbackTokenRow["ownerId"],
): Promise<FallbackTokenRow> {
  return { ...(await sealRow(ConnectionTypes.GITHUB)), ownerId };
}

function stubStore(row: FallbackTokenRow | undefined) {
  return { findFallbackToken: async () => row };
}

function seedToken(state: ConnectionState) {
  return seedConnection(shared.handle, {
    type: ConnectionTypes.GITHUB,
    state,
    secret: TOKEN,
    keyProvider: TEST_KEY_PROVIDER,
    keyRef: TEST_KEY_REF,
    host: GITHUB_HOST,
    ownerId: OWNER,
  });
}

describe("opening the URL fallback token's row", () => {
  it.each(OTHER_TYPES)("refuses a %s row and opens nothing", async (type) => {
    const opened = await openGitHubFallbackToken(
      TEST_KEY_PROVIDER,
      await sealRow(type),
    );

    expect(opened).toEqual({
      ok: false,
      error: { code: FallbackTokenRefusals.NOT_THE_FALLBACK_TOKEN },
    });
    expect(JSON.stringify(opened)).not.toContain(TOKEN);
  });

  it("opens the github row back to its token", async () => {
    const opened = await openGitHubFallbackToken(
      TEST_KEY_PROVIDER,
      await sealRow(ConnectionTypes.GITHUB),
    );

    expect(opened).toEqual({ ok: true, value: TOKEN });
  });
});

describe("opening the token for one GitHub account", () => {
  it("hands the token to the account that owns it", async () => {
    const store = stubStore(await makeTokenRow(OWNER));

    const opening = await openFallbackTokenFor(
      { store, keyProvider: TEST_KEY_PROVIDER },
      OWNER,
    );

    expect(opening).toEqual({
      kind: FallbackTokenOpenings.OWNED,
      token: TOKEN,
    });
  });

  it("serves another account nothing, opening nothing", async () => {
    const keyProvider = createEnvKeyProvider({});
    const store = stubStore(await makeTokenRow(OWNER));

    const opening = await openFallbackTokenFor(
      { store, keyProvider },
      SOMEONE_ELSE,
    );

    expect(opening).toEqual({ kind: FallbackTokenOpenings.NOT_SERVED });
  });

  it("serves nobody while no token is in use", async () => {
    const opening = await openFallbackTokenFor(
      { store: stubStore(undefined), keyProvider: TEST_KEY_PROVIDER },
      OWNER,
    );

    expect(opening).toEqual({ kind: FallbackTokenOpenings.NOT_SERVED });
  });

  it("says the owner is not known yet before any check found one", async () => {
    const store = stubStore(await makeTokenRow(undefined));

    const opening = await openFallbackTokenFor(
      { store, keyProvider: TEST_KEY_PROVIDER },
      OWNER,
    );

    expect(opening).toEqual({ kind: FallbackTokenOpenings.OWNER_PENDING });
  });

  it("answers the key failure, never the token, without the settings key", async () => {
    const store = stubStore(await makeTokenRow(OWNER));

    const opening = await openFallbackTokenFor(
      { store, keyProvider: createEnvKeyProvider({}) },
      OWNER,
    );

    expect(opening).toMatchObject({
      kind: FallbackTokenOpenings.UNOPENABLE,
      keyRef: TEST_KEY_REF,
    });
    expect(JSON.stringify(opening)).not.toContain(TOKEN);
  });
});

describe("reading the token's row", () => {
  it("answers the active github row with the owner its check found", async () => {
    const seeded = await seedToken(ConnectionStates.ACTIVE);
    await seedConnection(shared.handle, {
      type: ConnectionTypes.NOTION,
      state: ConnectionStates.ACTIVE,
      secret: TOKEN,
      keyProvider: TEST_KEY_PROVIDER,
      keyRef: TEST_KEY_REF,
    });

    const row = await createConnectionStore(shared.handle).findFallbackToken();

    expect(row).toMatchObject({
      id: seeded.id,
      type: ConnectionTypes.GITHUB,
      ownerId: OWNER,
    });
  });

  it.each([
    ConnectionStates.PENDING,
    ConnectionStates.FAILING,
    ConnectionStates.RETIRED,
  ])("answers nothing while the only github row is %s", async (state) => {
    await seedToken(state);

    const row = await createConnectionStore(shared.handle).findFallbackToken();

    expect(row).toBeUndefined();
  });
});

describe("recording the token's owner at its check", () => {
  it("activates a pending row with the owner its check read", async () => {
    const store = createConnectionStore(shared.handle);
    const saved = await store.savePending({
      type: ConnectionTypes.GITHUB,
      host: GITHUB_HOST,
      secret: TOKEN,
      setBy: SOMEONE_ELSE,
      keyProvider: TEST_KEY_PROVIDER,
      keyRef: TEST_KEY_REF,
    });
    if (!saved.ok) {
      throw new Error("setup: save failed");
    }

    await store.activate(saved.value.connection.id, OWNER);

    expect(await store.findFallbackToken()).toMatchObject({ ownerId: OWNER });
  });

  it("moves a live row's owner when a check reads another", async () => {
    const live = await seedToken(ConnectionStates.ACTIVE);
    const store = createConnectionStore(shared.handle);

    await store.activate(live.id, SOMEONE_ELSE);

    expect(await store.findFallbackToken()).toMatchObject({
      ownerId: SOMEONE_ELSE,
    });
  });

  it("keeps the owner of a row activated without one", async () => {
    const live = await seedToken(ConnectionStates.ACTIVE);
    const store = createConnectionStore(shared.handle);

    await store.activate(live.id);

    expect(await store.findFallbackToken()).toMatchObject({ ownerId: OWNER });
  });
});

describe("listing the token's row", () => {
  it("marks a token in use that no check has read the owner of", async () => {
    await seedConnection(shared.handle, {
      type: ConnectionTypes.GITHUB,
      state: ConnectionStates.ACTIVE,
      secret: TOKEN,
      keyProvider: TEST_KEY_PROVIDER,
      keyRef: TEST_KEY_REF,
      host: GITHUB_HOST,
    });

    const [row] = await createConnectionStore(shared.handle).list();

    expect(row?.awaitsOwner).toBe(true);
  });

  it("leaves a token whose owner is known unmarked", async () => {
    await seedToken(ConnectionStates.ACTIVE);

    const [row] = await createConnectionStore(shared.handle).list();

    expect(row?.awaitsOwner).toBeUndefined();
  });
});

interface RecheckStub {
  readonly asked: { type: ConnectionType; at: number }[];
  readonly store: {
    requestRecheck(type: ConnectionType, now: Date): Promise<RecheckRequest>;
  };
}

function stubRecheckStore(
  answer: () => Promise<RecheckRequest> = () =>
    Promise.resolve({ outcome: RecheckOutcomes.QUEUED }),
): RecheckStub {
  const asked: { type: ConnectionType; at: number }[] = [];
  return {
    asked,
    store: {
      requestRecheck(type, now) {
        asked.push({ type, at: now.getTime() });
        return answer();
      },
    },
  };
}

describe("asking for the token's check again", () => {
  it("asks once however often it is asked within the interval", () => {
    const stub = stubRecheckStore();
    let nowMs = 1_000;
    const recheck = createFallbackTokenRecheck({
      store: stub.store,
      onFailure: vi.fn(),
      now: () => new Date(nowMs),
    });

    recheck();
    nowMs += CONNECTION_RECHECK_MIN_INTERVAL_MS - 1;
    recheck();
    recheck();

    expect(stub.asked).toEqual([{ type: ConnectionTypes.GITHUB, at: 1_000 }]);
  });

  it("asks again once the interval has passed", () => {
    const stub = stubRecheckStore();
    let nowMs = 1_000;
    const recheck = createFallbackTokenRecheck({
      store: stub.store,
      onFailure: vi.fn(),
      now: () => new Date(nowMs),
    });

    recheck();
    nowMs += CONNECTION_RECHECK_MIN_INTERVAL_MS;
    recheck();

    expect(stub.asked).toHaveLength(2);
  });

  it("tells onFailure of a request that fails, and never throws", async () => {
    const stub = stubRecheckStore(() =>
      Promise.reject(new Error("connection reset")),
    );
    const onFailure = vi.fn();
    const recheck = createFallbackTokenRecheck({
      store: stub.store,
      onFailure,
    });

    expect(() => recheck()).not.toThrow();

    await vi.waitFor(() => expect(onFailure).toHaveBeenCalledTimes(1));
  });
});
