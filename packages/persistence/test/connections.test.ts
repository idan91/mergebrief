// The Connection store: a saved secret is sealed into its own row, the
// summary read carries nothing of it but its last four characters, and only
// the sealed read hands back what opening needs.
import { randomUUID } from "node:crypto";
import { ConnectionStates, ConnectionTypes } from "types/connections";
import { describe, expect, it } from "vitest";
import { CryptoErrorCodes } from "../src/auth/crypto";
import { createConnectionStore } from "../src/stores/connections";
import { openConnectionSecret } from "../src/stores/connections/seal";
import type {
  ConnectionSummary,
  PendingConnectionInput,
  SealedConnection,
} from "../src/stores/connections/types";
import { seedConnection, type SeedConnectionInput } from "../src/testing";
import { isReviewerId } from "../src/types";
import {
  TEST_KEY_PROVIDER,
  TEST_KEY_REF,
  brandWith,
  expectCheckViolation,
  registerSharedPglite,
} from "./helpers";

const shared = registerSharedPglite();

const SECRET = "sk-ant-api03-not-a-real-key-0123456789abcdef";
const OTHER_SECRET = "sk-ant-api03-another-fake-key-fedcba9876543210";
const OPERATOR = brandWith(isReviewerId, 4242n);
const HOST = "api.anthropic.com";
const EARLIER = new Date("2026-12-09T08:00:00.000Z");
const LATER = new Date("2026-12-10T08:00:00.000Z");

function makePending(
  overrides: Partial<PendingConnectionInput> = {},
): PendingConnectionInput {
  return {
    type: ConnectionTypes.ANTHROPIC,
    host: HOST,
    secret: SECRET,
    setBy: OPERATOR,
    keyProvider: TEST_KEY_PROVIDER,
    keyRef: TEST_KEY_REF,
    ...overrides,
  };
}

async function savePending(
  overrides: Partial<PendingConnectionInput> = {},
): Promise<ConnectionSummary> {
  const store = createConnectionStore(shared.handle);
  const saved = await store.savePending(makePending(overrides));
  if (!saved.ok) {
    throw new Error(`setup: save failed (${saved.error.code})`);
  }
  return saved.value;
}

function seed(
  overrides: Partial<SeedConnectionInput> = {},
): Promise<ConnectionSummary> {
  return seedConnection(shared.handle, {
    type: ConnectionTypes.ANTHROPIC,
    state: ConnectionStates.ACTIVE,
    secret: SECRET,
    keyProvider: TEST_KEY_PROVIDER,
    keyRef: TEST_KEY_REF,
    ...overrides,
  });
}

async function listStates(): Promise<string[]> {
  const rows = await createConnectionStore(shared.handle).list();
  return rows.map((row) => `${row.type}:${row.state}`);
}

async function openSealed(sealed: SealedConnection | undefined) {
  if (sealed === undefined) {
    throw new Error("expected a sealed row");
  }
  return openConnectionSecret(TEST_KEY_PROVIDER, sealed);
}

interface RawRow {
  readonly state: string;
  readonly type?: string;
  readonly host?: string;
  readonly sealedSecret?: string | null;
  readonly keyRef?: string;
  readonly lastFour?: string;
  readonly retiredAt?: Date | null;
}

/** A row written past the store, for the constraints the store never trips. */
function insertRaw(row: RawRow): Promise<unknown> {
  return shared.harness.raw(
    `insert into connection
       (id, type, host, state, sealed_secret, key_ref, last_four, retired_at)
     values ($1, $2, $3, $4, $5, $6, $7, $8)`,
    [
      randomUUID(),
      row.type ?? ConnectionTypes.ANTHROPIC,
      row.host ?? HOST,
      row.state,
      row.sealedSecret === undefined ? "v1.not-opened" : row.sealedSecret,
      row.keyRef ?? TEST_KEY_REF,
      row.lastFour ?? "",
      row.retiredAt ?? null,
    ],
  );
}

describe("saving a pending Connection", () => {
  it("stores a v1 sealed secret and the plaintext nowhere", async () => {
    await savePending();

    const rows = await shared.harness.raw("select * from connection");
    const stored = JSON.stringify(rows, (_key, value: unknown) =>
      typeof value === "bigint" ? String(value) : value,
    );
    expect(rows).toHaveLength(1);
    expect(String(rows[0]?.["sealed_secret"]).startsWith("v1.")).toBe(true);
    expect(stored).not.toContain(SECRET);
  });

  it("answers the pending row with who saved it and its last four", async () => {
    const saved = await savePending();

    expect(saved).toMatchObject({
      type: ConnectionTypes.ANTHROPIC,
      host: HOST,
      state: ConnectionStates.PENDING,
      lastFour: "cdef",
      setBy: OPERATOR,
      lastCheckAt: undefined,
      lastCheckError: undefined,
      retiredAt: undefined,
    });
    expect(saved.setAt).toBeInstanceOf(Date);
  });

  it("records no saver for a secret the instance seals itself", async () => {
    const saved = await savePending({ setBy: undefined });

    expect(saved.setBy).toBeUndefined();
  });

  it.each([
    ["a 15 character secret shows nothing", "abcdefghijklmno", ""],
    ["a 16 character secret shows four", "abcdefghijklmnop", "mnop"],
  ])("%s", async (_name, secret, lastFour) => {
    const saved = await savePending({ secret });

    expect(saved.lastFour).toBe(lastFour);
  });

  it("replaces the type's older pending and rejected rows", async () => {
    await savePending();
    await seed({ state: ConnectionStates.REJECTED });

    const saved = await savePending({ secret: OTHER_SECRET });

    const rows = await createConnectionStore(shared.handle).list();
    expect(rows.map((row) => row.id)).toEqual([saved.id]);
    expect(saved.lastFour).toBe("3210");
  });

  it("leaves live, retired and other types' rows alone", async () => {
    await seed({ state: ConnectionStates.ACTIVE, setAt: LATER });
    await seed({ state: ConnectionStates.RETIRED, setAt: EARLIER });
    await savePending({ type: ConnectionTypes.OPENAI, host: "api.openai.com" });

    await savePending();

    expect(await listStates()).toEqual([
      "anthropic:retired",
      "anthropic:active",
      "anthropic:pending",
      "openai:pending",
    ]);
  });

  it("stores nothing and keeps the older pending row on a key failure", async () => {
    const older = await savePending();
    const store = createConnectionStore(shared.handle);

    const saved = await store.savePending(
      makePending({ secret: OTHER_SECRET, keyRef: "SETTINGS_KEY_V9" }),
    );

    expect(saved).toMatchObject({
      ok: false,
      error: { code: CryptoErrorCodes.KEY_UNAVAILABLE },
    });
    expect((await store.list()).map((row) => row.id)).toEqual([older.id]);
  });

  it("refuses an empty secret and stores nothing", async () => {
    const store = createConnectionStore(shared.handle);

    const saved = await store.savePending(makePending({ secret: "" }));

    expect(saved).toMatchObject({
      ok: false,
      error: { code: CryptoErrorCodes.EMPTY_PLAINTEXT },
    });
    expect(await store.list()).toEqual([]);
  });
});

describe("reading Connections", () => {
  it("lists rows by type, then by when each was saved", async () => {
    await seed({ type: ConnectionTypes.OPENAI, host: "api.openai.com" });
    await seed({ state: ConnectionStates.PENDING, setAt: LATER });
    await seed({ state: ConnectionStates.FAILING, setAt: EARLIER });

    expect(await listStates()).toEqual([
      "anthropic:failing",
      "anthropic:pending",
      "openai:active",
    ]);
  });

  it("carries the last check and the retirement of a row", async () => {
    await seed({
      state: ConnectionStates.RETIRED,
      setBy: OPERATOR,
      setAt: EARLIER,
      lastCheckAt: EARLIER,
      lastCheckError: "invalid x-api-key",
      retiredAt: LATER,
    });

    const [row] = await createConnectionStore(shared.handle).list();

    expect(row).toMatchObject({
      state: ConnectionStates.RETIRED,
      setBy: OPERATOR,
      setAt: EARLIER,
      lastCheckAt: EARLIER,
      lastCheckError: "invalid x-api-key",
      retiredAt: LATER,
    });
  });

  it("lists no field that holds the secret or names its key", async () => {
    await seed({ state: ConnectionStates.ACTIVE });
    await seed({ state: ConnectionStates.REJECTED });

    const rows = await createConnectionStore(shared.handle).list();

    for (const row of rows) {
      expect(Object.keys(row).toSorted()).toEqual([
        "host",
        "id",
        "lastCheckAt",
        "lastCheckError",
        "lastFour",
        "retiredAt",
        "setAt",
        "setBy",
        "state",
        "type",
      ]);
    }
    expect(JSON.stringify(rows.map((row) => row.lastFour))).not.toContain(
      SECRET,
    );
  });

  it("hands the opener every row that holds a secret", async () => {
    await seed({ state: ConnectionStates.ACTIVE });
    await seed({ state: ConnectionStates.PENDING, secret: OTHER_SECRET });
    await seed({ state: ConnectionStates.RETIRED });
    await seed({ state: ConnectionStates.REJECTED });

    const sealed = await createConnectionStore(shared.handle).listSealed();

    const states = sealed.map((row) => row.state).toSorted();
    expect(states).toEqual([
      ConnectionStates.ACTIVE,
      ConnectionStates.PENDING,
      ConnectionStates.RETIRED,
    ]);
  });

  it("opens a saved row back to its secret", async () => {
    await savePending();

    const [sealed] = await createConnectionStore(shared.handle).listSealed();

    expect(await openSealed(sealed)).toEqual({ ok: true, value: SECRET });
  });

  it.each([
    ["host", "update connection set host = 'evil.example'"],
    ["type", "update connection set type = 'openai'"],
  ])("no longer opens a row whose %s changed", async (_name, change) => {
    await savePending();
    await shared.harness.raw(change);

    const [sealed] = await createConnectionStore(shared.handle).listSealed();

    expect(await openSealed(sealed)).toMatchObject({
      ok: false,
      error: { code: CryptoErrorCodes.AUTHENTICATION_FAILED },
    });
  });
});

describe("the connection table's own rules", () => {
  it.each([
    [ConnectionStates.ACTIVE, ConnectionStates.FAILING],
    [ConnectionStates.FAILING, ConnectionStates.FAILING],
  ])("holds one live row per type: %s then %s", async (first, second) => {
    await seed({ state: first });

    await expectCheckViolation(
      seed({ state: second }),
      "connection_live_type_key",
    );
  });

  it("holds one pending and one rejected row per type", async () => {
    await seed({ state: ConnectionStates.PENDING });
    await seed({ state: ConnectionStates.REJECTED });

    await expectCheckViolation(
      seed({ state: ConnectionStates.PENDING }),
      "connection_pending_type_key",
    );
    await expectCheckViolation(
      seed({ state: ConnectionStates.REJECTED }),
      "connection_rejected_type_key",
    );
  });

  it("holds any number of retired rows of a type", async () => {
    await seed({ state: ConnectionStates.RETIRED });
    await seed({ state: ConnectionStates.RETIRED });

    expect(await listStates()).toEqual([
      "anthropic:retired",
      "anthropic:retired",
    ]);
  });

  it.each([
    ["an unknown type", { state: "active", type: "github" }, "type_check"],
    ["an unknown state", { state: "replaced" }, "state_check"],
    ["an empty host", { state: "active", host: "" }, "host_check"],
    ["an empty key ref", { state: "active", keyRef: "" }, "key_ref_check"],
    [
      "five shown characters",
      { state: "active", lastFour: "abcde" },
      "last_four_check",
    ],
    [
      "a live row with no secret",
      { state: "active", sealedSecret: null },
      "sealed_secret_check",
    ],
    [
      "a rejected row that kept its secret",
      { state: "rejected" },
      "sealed_secret_check",
    ],
    ["a retired row with no date", { state: "retired" }, "retired_at_check"],
    [
      "a live row with a retirement date",
      { state: "active", retiredAt: LATER },
      "retired_at_check",
    ],
  ] as const)("refuses %s", async (_name, row, constraint) => {
    await expectCheckViolation(insertRaw(row), `connection_${constraint}`);
  });
});
