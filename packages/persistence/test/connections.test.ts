// The Connection store: a saved secret is sealed into its own row, the
// summary read carries nothing of it but its last four characters, and only
// the sealed read hands back what opening needs.
import { randomBytes, randomUUID } from "node:crypto";
import {
  ConnectionLimits,
  ConnectionStates,
  ConnectionTypes,
} from "types/connections";
import { describe, expect, it, onTestFinished } from "vitest";
import {
  createEnvKeyProvider,
  CryptoErrorCodes,
  type KeyProvider,
} from "../src/auth/crypto";
import { createConnectionStore } from "../src/stores/connections";
import {
  CONNECTION_CHECK_ERROR_MAX_LENGTH,
  CONNECTION_RECHECK_MIN_INTERVAL_MS,
} from "../src/stores/connections/consts";
import { openConnectionSecret } from "../src/stores/connections/seal";
import {
  RecheckOutcomes,
  type ConnectionSummary,
  type PendingConnectionInput,
  type SealedConnection,
} from "../src/stores/connections/types";
import {
  formatJiraCredential,
  parseJiraCredential,
} from "../src/stores/connections/jira-credential";
import { ConnectionWriteError } from "../src/stores/connections/utils";
import { CONNECTION_CHECK_MAX_ATTEMPTS } from "../src/stores/queue";
import {
  createPgliteHarness,
  seedConnection,
  type SeedConnectionInput,
} from "../src/testing";
import { isConnectionId, isReviewerId } from "../src/types";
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
  return saved.value.connection;
}

/** The check jobs queued so far, as the worker would read them. */
function readCheckJobs(): Promise<Record<string, unknown>[]> {
  return shared.harness.raw(
    `select task_identifier, payload, key, max_attempts
       from graphile_worker.jobs order by id`,
  );
}

async function findRow(id: string): Promise<ConnectionSummary | undefined> {
  const rows = await createConnectionStore(shared.handle).list();
  return rows.find((row) => row.id === id);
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
        "awaitsOwner",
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

  it("hands each sealed row its last check's time and refusal", async () => {
    const checkedAt = new Date("2026-12-01T00:00:00.000Z");
    await seed({
      state: ConnectionStates.FAILING,
      setAt: new Date("2026-11-01T00:00:00.000Z"),
      lastCheckAt: checkedAt,
      lastCheckError: "invalid x-api-key",
    });
    await seed({
      state: ConnectionStates.PENDING,
      secret: OTHER_SECRET,
      setAt: new Date("2026-12-02T00:00:00.000Z"),
    });

    const sealed = await createConnectionStore(shared.handle).listSealed();

    expect(
      sealed.map(({ state, lastCheckAt, lastCheckError }) => ({
        state,
        lastCheckAt,
        lastCheckError,
      })),
    ).toEqual([
      {
        state: ConnectionStates.FAILING,
        lastCheckAt: checkedAt,
        lastCheckError: "invalid x-api-key",
      },
      {
        state: ConnectionStates.PENDING,
        lastCheckAt: undefined,
        lastCheckError: undefined,
      },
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

describe("a tracker's Connection", () => {
  const JIRA_TOKEN = "ATATT3xFfGF0-not-a-real-jira-token-wxyz";
  const JIRA_SITE_HOST = "https://acme.atlassian.net";

  it("saves a Notion and a Jira Connection beside a provider's", async () => {
    await savePending();
    await savePending({
      type: ConnectionTypes.NOTION,
      host: "https://api.notion.com",
      secret: "ntn_not-a-real-notion-token-0123456789",
    });
    await savePending({
      type: ConnectionTypes.JIRA,
      host: JIRA_SITE_HOST,
      secret: formatJiraCredential({
        email: "ops@acme.test",
        token: JIRA_TOKEN,
      }),
    });

    expect(await listStates()).toEqual([
      "anthropic:pending",
      "jira:pending",
      "notion:pending",
    ]);
  });

  it("shows the last four of a Jira token, never of its email", async () => {
    const saved = await savePending({
      type: ConnectionTypes.JIRA,
      host: JIRA_SITE_HOST,
      secret: formatJiraCredential({
        email: "ops@acme.test",
        token: JIRA_TOKEN,
      }),
    });

    expect(saved.lastFour).toBe("wxyz");
  });

  it("opens a Jira row back to its email and token for its own site only", async () => {
    await savePending({
      type: ConnectionTypes.JIRA,
      host: JIRA_SITE_HOST,
      secret: formatJiraCredential({
        email: "ops@acme.test",
        token: JIRA_TOKEN,
      }),
    });
    const [sealed] = await createConnectionStore(shared.handle).listSealed();
    if (sealed === undefined) {
      throw new Error("expected a sealed row");
    }

    const opened = await openSealed(sealed);
    const otherSite = await openSealed({
      ...sealed,
      host: "https://evil.atlassian.net",
    });

    expect(opened.ok && parseJiraCredential(opened.value)).toEqual({
      email: "ops@acme.test",
      token: JIRA_TOKEN,
    });
    expect(otherSite).toMatchObject({
      ok: false,
      error: { code: CryptoErrorCodes.AUTHENTICATION_FAILED },
    });
  });

  it.each([
    "",
    "not json",
    "[]",
    '{"email":"a@b.test"}',
    '{"email":1,"token":"t"}',
  ])("reads no Jira credential out of %j", (plaintext) => {
    expect(parseJiraCredential(plaintext)).toBeUndefined();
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
    ["an unknown type", { state: "active", type: "gitlab" }, "type_check"],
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

describe("sealing a secret the instance read itself", () => {
  function saveFirstActive(secret: string = SECRET) {
    return createConnectionStore(shared.handle).saveFirstActive({
      type: ConnectionTypes.ANTHROPIC,
      host: HOST,
      secret,
      keyProvider: TEST_KEY_PROVIDER,
      keyRef: TEST_KEY_REF,
    });
  }

  it("stores the type's live active row, saved by nobody", async () => {
    const saved = await saveFirstActive();

    expect(saved).toMatchObject({
      ok: true,
      value: {
        type: ConnectionTypes.ANTHROPIC,
        host: HOST,
        state: ConnectionStates.ACTIVE,
        lastFour: "cdef",
        setBy: undefined,
      },
    });
    const sealed = await createConnectionStore(shared.handle).listSealed();
    expect(await openSealed(sealed[0])).toEqual({ ok: true, value: SECRET });
  });

  it.each([ConnectionStates.ACTIVE, ConnectionStates.FAILING])(
    "stores nothing over a live %s row",
    async (state) => {
      await seed({ state, secret: OTHER_SECRET });

      const saved = await saveFirstActive();

      expect(saved).toEqual({ ok: true, value: undefined });
      expect(await listStates()).toEqual([`anthropic:${state}`]);
    },
  );

  it("never seals back a Connection that was removed", async () => {
    await seed({ state: ConnectionStates.RETIRED });

    const saved = await saveFirstActive();

    expect(saved).toEqual({ ok: true, value: undefined });
    expect(await listStates()).toEqual(["anthropic:retired"]);
  });

  it("stores beside a pending row and another type's live row", async () => {
    await seed({ state: ConnectionStates.PENDING, secret: OTHER_SECRET });
    await seed({ type: ConnectionTypes.OPENAI });

    const saved = await saveFirstActive();

    expect(saved.ok && saved.value?.state).toBe(ConnectionStates.ACTIVE);
    expect(await listStates()).toEqual([
      "anthropic:pending",
      "anthropic:active",
      "openai:active",
    ]);
  });

  it("stores one row for two boots that race", async () => {
    const saves = await Promise.all([saveFirstActive(), saveFirstActive()]);

    const stored = saves.filter((save) => save.ok && save.value !== undefined);
    expect(stored).toHaveLength(1);
    expect(await listStates()).toEqual(["anthropic:active"]);
  });

  it("stores nothing on a key failure", async () => {
    const saved = await createConnectionStore(shared.handle).saveFirstActive({
      type: ConnectionTypes.ANTHROPIC,
      host: HOST,
      secret: SECRET,
      keyProvider: TEST_KEY_PROVIDER,
      keyRef: "NO_SUCH_KEY",
    });

    expect(saved.ok).toBe(false);
    expect(await listStates()).toEqual([]);
  });
});

describe("marking a Connection failing", () => {
  it("moves a live row to failing with the refusal and its time", async () => {
    const live = await seed();

    const marked = await createConnectionStore(shared.handle).markFailing(
      live.id,
      "401 invalid x-api-key",
    );

    expect(marked).toBe(true);
    const rows = await createConnectionStore(shared.handle).list();
    expect(rows[0]).toMatchObject({
      id: live.id,
      state: ConnectionStates.FAILING,
      lastCheckError: "401 invalid x-api-key",
    });
    expect(rows[0]?.lastCheckAt).toBeInstanceOf(Date);
  });

  it.each([ConnectionStates.PENDING, ConnectionStates.RETIRED])(
    "leaves a %s row as it is",
    async (state) => {
      const row = await seed({ state });

      const marked = await createConnectionStore(shared.handle).markFailing(
        row.id,
        "401",
      );

      expect(marked).toBe(false);
      expect(await listStates()).toEqual([`anthropic:${state}`]);
    },
  );

  it("marks only the row it names", async () => {
    const live = await seed();
    await seed({ type: ConnectionTypes.OPENAI });

    await createConnectionStore(shared.handle).markFailing(live.id, "401");

    expect(await listStates()).toEqual(["anthropic:failing", "openai:active"]);
  });

  it("keeps no more of the refusal than the cap", async () => {
    const live = await seed();

    await createConnectionStore(shared.handle).markFailing(
      live.id,
      "x".repeat(CONNECTION_CHECK_ERROR_MAX_LENGTH + 50),
    );

    const rows = await createConnectionStore(shared.handle).list();
    expect(rows[0]?.lastCheckError).toHaveLength(
      CONNECTION_CHECK_ERROR_MAX_LENGTH,
    );
  });
});

describe("marking a Connection this process cannot open failing", () => {
  it("moves a live row to failing and keeps the time of its last check", async () => {
    const checkedAt = new Date("2026-12-01T00:00:00.000Z");
    const live = await seed({ lastCheckAt: checkedAt });

    const marked = await createConnectionStore(shared.handle).markUnopenable(
      live.id,
      "the secret does not open",
    );

    expect(marked).toBe(true);
    const rows = await createConnectionStore(shared.handle).list();
    expect(rows[0]).toMatchObject({
      state: ConnectionStates.FAILING,
      lastCheckError: "the secret does not open",
      lastCheckAt: checkedAt,
    });
  });

  it("leaves a row it never checked with no check time", async () => {
    const live = await seed();

    await createConnectionStore(shared.handle).markUnopenable(live.id, "x");

    const rows = await createConnectionStore(shared.handle).list();
    expect(rows[0]?.lastCheckAt).toBeUndefined();
  });

  it.each([ConnectionStates.PENDING, ConnectionStates.RETIRED])(
    "leaves a %s row as it is",
    async (state) => {
      const row = await seed({ state });

      const marked = await createConnectionStore(shared.handle).markUnopenable(
        row.id,
        "x",
      );

      expect(marked).toBe(false);
      expect(await listStates()).toEqual([`anthropic:${state}`]);
    },
  );
});

describe("re-sealing under the current key ref", () => {
  const OLD_REF = "SETTINGS_KEY_V1";
  const NEW_REF = "SETTINGS_KEY_V2";
  const keys = {
    [OLD_REF]: randomBytes(32).toString("base64"),
    [NEW_REF]: randomBytes(32).toString("base64"),
  };
  const BOTH_KEYS = createEnvKeyProvider(keys);
  const NEW_KEY_ONLY = createEnvKeyProvider({ [NEW_REF]: keys[NEW_REF] });

  function seedUnderOldRef(overrides: Partial<SeedConnectionInput> = {}) {
    return seed({ keyProvider: BOTH_KEYS, keyRef: OLD_REF, ...overrides });
  }

  function reseal(keyProvider: KeyProvider) {
    return createConnectionStore(shared.handle).reseal({
      keyProvider,
      keyRef: NEW_REF,
    });
  }

  it("opens every row under the new ref afterwards, ids unchanged", async () => {
    const live = await seedUnderOldRef();
    const retired = await seedUnderOldRef({
      state: ConnectionStates.RETIRED,
      secret: OTHER_SECRET,
      setAt: EARLIER,
    });

    const outcome = await reseal(BOTH_KEYS);

    expect(outcome).toEqual({
      ok: true,
      value: { resealed: 2, unopenable: [] },
    });
    const sealed = await createConnectionStore(shared.handle).listSealed();
    expect(sealed.map((row) => [row.id, row.keyRef])).toEqual([
      [retired.id, NEW_REF],
      [live.id, NEW_REF],
    ]);
    const opened = await Promise.all(
      sealed.map((row) => openConnectionSecret(NEW_KEY_ONLY, row)),
    );
    expect(opened).toEqual([
      { ok: true, value: OTHER_SECRET },
      { ok: true, value: SECRET },
    ]);
  });

  it("leaves a row already under the current ref untouched", async () => {
    await seed({ keyProvider: BOTH_KEYS, keyRef: NEW_REF });
    const before = await createConnectionStore(shared.handle).listSealed();

    const outcome = await reseal(BOTH_KEYS);

    expect(outcome).toEqual({
      ok: true,
      value: { resealed: 0, unopenable: [] },
    });
    expect(await createConnectionStore(shared.handle).listSealed()).toEqual(
      before,
    );
  });

  it("reports a row whose old key is gone and leaves it", async () => {
    const stranded = await seedUnderOldRef();
    const before = await createConnectionStore(shared.handle).listSealed();

    const outcome = await reseal(NEW_KEY_ONLY);

    expect(outcome).toEqual({
      ok: true,
      value: {
        resealed: 0,
        unopenable: [{ id: stranded.id, type: ConnectionTypes.ANTHROPIC }],
      },
    });
    expect(await createConnectionStore(shared.handle).listSealed()).toEqual(
      before,
    );
  });

  it("fails and rewrites nothing when the current key does not seal", async () => {
    await seedUnderOldRef();
    const before = await createConnectionStore(shared.handle).listSealed();

    const outcome = await reseal(
      createEnvKeyProvider({ [OLD_REF]: keys[OLD_REF] }),
    );

    expect(outcome.ok).toBe(false);
    expect(await createConnectionStore(shared.handle).listSealed()).toEqual(
      before,
    );
  });
});

describe("queueing a saved secret's check", () => {
  it("queues one check job that names the row and nothing else", async () => {
    const saved = await savePending();

    expect(await readCheckJobs()).toEqual([
      {
        task_identifier: "check-connection",
        payload: { connection_id: saved.id },
        key: `check-connection:${saved.id}`,
        max_attempts: CONNECTION_CHECK_MAX_ATTEMPTS,
      },
    ]);
  });

  it("queues nothing when the secret does not seal", async () => {
    const store = createConnectionStore(shared.handle);

    await store.savePending(makePending({ keyRef: "SETTINGS_KEY_V9" }));

    expect(await readCheckJobs()).toEqual([]);
  });

  /** Its own database: the shared one resets rows, not a dropped function. */
  async function openStoreWithoutQueue() {
    const harness = await createPgliteHarness();
    onTestFinished(() => harness.close());
    await harness.raw(
      "drop function graphile_worker.add_job(text, json, text, timestamptz, int, text, int)",
    );
    return createConnectionStore(harness.handle);
  }

  it("stores no row when the check cannot be queued", async () => {
    const store = await openStoreWithoutQueue();

    await expect(store.savePending(makePending())).rejects.toBeInstanceOf(
      ConnectionWriteError,
    );

    expect(await store.list()).toEqual([]);
  });

  it("names nothing a refused write bound in its error", async () => {
    const store = await openStoreWithoutQueue();

    const failure: unknown = await store
      .savePending(makePending())
      .catch((error: unknown) => error);

    const shown = `${String(failure)} ${JSON.stringify(failure)}`;
    expect(failure).toMatchObject({ sqlState: "42883" });
    expect(shown).not.toContain("v1.");
    expect(shown).not.toContain(TEST_KEY_REF);
    expect((failure as Error).cause).toBeUndefined();
  });

  it("says whether the type holds a secret in use", async () => {
    const store = createConnectionStore(shared.handle);
    const first = await store.savePending(makePending());
    await seed({ state: ConnectionStates.FAILING });

    const second = await store.savePending(makePending());

    expect(first).toMatchObject({ ok: true, value: { replacesLive: false } });
    expect(second).toMatchObject({ ok: true, value: { replacesLive: true } });
  });
});

describe("reading one sealed row", () => {
  it("hands back the row its id names, ready to open", async () => {
    const saved = await savePending();
    await seed({ type: ConnectionTypes.OPENAI });

    const sealed = await createConnectionStore(shared.handle).findSealed(
      saved.id,
    );

    expect(sealed).toMatchObject({
      id: saved.id,
      state: ConnectionStates.PENDING,
    });
    expect(await openSealed(sealed)).toEqual({ ok: true, value: SECRET });
  });

  it("answers nothing for a rejected row or an unknown id", async () => {
    const rejected = await seed({ state: ConnectionStates.REJECTED });
    const unknown = brandWith(isConnectionId, randomUUID());
    const store = createConnectionStore(shared.handle);

    expect(await store.findSealed(rejected.id)).toBeUndefined();
    expect(await store.findSealed(unknown)).toBeUndefined();
  });
});

describe("activating a checked Connection", () => {
  it("makes a pending row the type's active row", async () => {
    const pending = await savePending();

    const activated = await createConnectionStore(shared.handle).activate(
      pending.id,
    );

    const row = await findRow(pending.id);
    expect(activated).toBe(true);
    expect(row).toMatchObject({
      state: ConnectionStates.ACTIVE,
      lastCheckError: undefined,
    });
    expect(row?.lastCheckAt).toBeInstanceOf(Date);
  });

  it.each([ConnectionStates.ACTIVE, ConnectionStates.FAILING])(
    "retires the %s row a pending one replaces, secret kept",
    async (state) => {
      const older = await seed({ state, setAt: EARLIER });
      const pending = await savePending({ secret: OTHER_SECRET });
      const store = createConnectionStore(shared.handle);

      await store.activate(pending.id);

      const retired = await findRow(older.id);
      expect(await listStates()).toEqual([
        "anthropic:retired",
        "anthropic:active",
      ]);
      expect(retired?.retiredAt).toBeInstanceOf(Date);
      expect(await openSealed(await store.findSealed(older.id))).toEqual({
        ok: true,
        value: SECRET,
      });
    },
  );

  it("leaves another type's live row alone", async () => {
    await seed({ type: ConnectionTypes.OPENAI });
    const pending = await savePending();

    await createConnectionStore(shared.handle).activate(pending.id);

    expect(await listStates()).toEqual(["anthropic:active", "openai:active"]);
  });

  it("makes a failing row active again and clears its error", async () => {
    const failing = await seed({
      state: ConnectionStates.FAILING,
      lastCheckError: "401 invalid x-api-key",
    });

    const activated = await createConnectionStore(shared.handle).activate(
      failing.id,
    );

    expect(activated).toBe(true);
    expect(await findRow(failing.id)).toMatchObject({
      state: ConnectionStates.ACTIVE,
      lastCheckError: undefined,
    });
  });

  it.each([ConnectionStates.RETIRED, ConnectionStates.REJECTED])(
    "refuses a %s row and moves nothing",
    async (state) => {
      const live = await seed({ setAt: EARLIER });
      const row = await seed({ state, setAt: LATER });

      const activated = await createConnectionStore(shared.handle).activate(
        row.id,
      );

      expect(activated).toBe(false);
      expect((await findRow(row.id))?.state).toBe(state);
      expect((await findRow(live.id))?.state).toBe(ConnectionStates.ACTIVE);
    },
  );

  it("refuses a row that is gone", async () => {
    const live = await seed();
    const gone = brandWith(isConnectionId, randomUUID());

    const activated = await createConnectionStore(shared.handle).activate(gone);

    expect(activated).toBe(false);
    expect((await findRow(live.id))?.state).toBe(ConnectionStates.ACTIVE);
  });
});

describe("rejecting a checked Connection", () => {
  it("deletes a pending row's secret and keeps the error", async () => {
    const pending = await savePending();
    const store = createConnectionStore(shared.handle);

    const state = await store.reject(pending.id, "401 invalid x-api-key");

    const raw = await shared.harness.raw(
      "select sealed_secret from connection",
    );
    const row = await findRow(pending.id);
    expect(state).toBe(ConnectionStates.REJECTED);
    expect(raw).toEqual([{ sealed_secret: null }]);
    expect(row).toMatchObject({
      state: ConnectionStates.REJECTED,
      lastCheckError: "401 invalid x-api-key",
    });
    expect(row?.lastCheckAt).toBeInstanceOf(Date);
  });

  it("leaves the key in use working when its replacement fails", async () => {
    const live = await seed({ setAt: EARLIER });
    const pending = await savePending({ secret: OTHER_SECRET });
    const store = createConnectionStore(shared.handle);

    await store.reject(pending.id, "401");

    expect(await listStates()).toEqual([
      "anthropic:active",
      "anthropic:rejected",
    ]);
    expect(await openSealed(await store.findSealed(live.id))).toEqual({
      ok: true,
      value: SECRET,
    });
  });

  it.each([ConnectionStates.ACTIVE, ConnectionStates.FAILING])(
    "marks a %s row failing and keeps its secret",
    async (seeded) => {
      const live = await seed({ state: seeded });
      const store = createConnectionStore(shared.handle);

      const state = await store.reject(live.id, "401 key revoked");

      expect(state).toBe(ConnectionStates.FAILING);
      expect(await findRow(live.id)).toMatchObject({
        state: ConnectionStates.FAILING,
        lastCheckError: "401 key revoked",
      });
      expect(await openSealed(await store.findSealed(live.id))).toEqual({
        ok: true,
        value: SECRET,
      });
    },
  );

  it.each([ConnectionStates.RETIRED, ConnectionStates.REJECTED])(
    "leaves a %s row as it is",
    async (seeded) => {
      const row = await seed({ state: seeded, lastCheckError: "first" });

      const state = await createConnectionStore(shared.handle).reject(
        row.id,
        "second",
      );

      expect(state).toBeUndefined();
      expect(await findRow(row.id)).toMatchObject({
        state: seeded,
        lastCheckError: "first",
      });
    },
  );

  it("keeps no more of the error than the cap", async () => {
    const pending = await savePending();

    await createConnectionStore(shared.handle).reject(
      pending.id,
      "x".repeat(CONNECTION_CHECK_ERROR_MAX_LENGTH + 50),
    );

    expect((await findRow(pending.id))?.lastCheckError).toHaveLength(
      CONNECTION_CHECK_ERROR_MAX_LENGTH,
    );
  });
});

describe("asking for a key in use to be checked again", () => {
  const NOW = new Date("2026-12-10T12:00:00.000Z");
  const RECHECK_KEY = "check-connection:recheck:anthropic";

  function agoMs(ms: number): Date {
    return new Date(NOW.getTime() - ms);
  }

  it("queues the live row's check under the type's own key", async () => {
    const live = await seed({ state: ConnectionStates.FAILING });

    const request = await createConnectionStore(shared.handle).requestRecheck(
      ConnectionTypes.ANTHROPIC,
      NOW,
    );

    expect(request).toEqual({ outcome: RecheckOutcomes.QUEUED });
    expect(await readCheckJobs()).toMatchObject([
      {
        task_identifier: "check-connection",
        payload: { connection_id: live.id },
        key: RECHECK_KEY,
        max_attempts: CONNECTION_CHECK_MAX_ATTEMPTS,
      },
    ]);
  });

  const WAIT_FOR_A_QUEUED_CHECK = {
    outcome: RecheckOutcomes.TOO_SOON,
    retryAfterSeconds: CONNECTION_RECHECK_MIN_INTERVAL_MS / 1000,
  };

  /** The re-check job's attempts and due time, as graphile holds them. */
  function readRecheckProgress(): Promise<Record<string, unknown>[]> {
    return shared.harness.raw(
      `select attempts, run_at from graphile_worker.jobs where key = '${RECHECK_KEY}'`,
    );
  }

  it("refuses a second request while the first one's check waits", async () => {
    await seed();
    const store = createConnectionStore(shared.handle);
    await store.requestRecheck(ConnectionTypes.ANTHROPIC, NOW);

    const second = await store.requestRecheck(ConnectionTypes.ANTHROPIC, NOW);

    expect(second).toEqual(WAIT_FOR_A_QUEUED_CHECK);
    expect(await readCheckJobs()).toHaveLength(1);
  });

  it("refuses a request while the check is running", async () => {
    await seed();
    const store = createConnectionStore(shared.handle);
    await store.requestRecheck(ConnectionTypes.ANTHROPIC, NOW);
    await shared.harness.raw(
      `update graphile_worker.jobs set locked_at = now() where key = '${RECHECK_KEY}'`,
    );

    const second = await store.requestRecheck(ConnectionTypes.ANTHROPIC, NOW);

    expect(second).toEqual(WAIT_FOR_A_QUEUED_CHECK);
    expect(await readCheckJobs()).toHaveLength(1);
  });

  it("takes a request when the lock is older than any check runs", async () => {
    await seed();
    const store = createConnectionStore(shared.handle);
    await store.requestRecheck(ConnectionTypes.ANTHROPIC, NOW);
    await shared.harness.raw(
      `update graphile_worker.jobs
          set locked_at = now() - interval '11 minutes'
        where key = '${RECHECK_KEY}'`,
    );

    const second = await store.requestRecheck(ConnectionTypes.ANTHROPIC, NOW);

    expect(second).toEqual({ outcome: RecheckOutcomes.QUEUED });
    const waiting = await shared.harness.raw(
      `select locked_at from graphile_worker.jobs where key = '${RECHECK_KEY}'`,
    );
    expect(waiting).toEqual([{ locked_at: null }]);
  });

  it("leaves a check waiting out a retry's backoff as it is", async () => {
    await seed();
    const store = createConnectionStore(shared.handle);
    await store.requestRecheck(ConnectionTypes.ANTHROPIC, NOW);
    await shared.harness.raw(
      `update graphile_worker.jobs
          set attempts = 2, run_at = now() + interval '30 seconds'
        where key = '${RECHECK_KEY}'`,
    );
    const inBackoff = await readRecheckProgress();

    const second = await store.requestRecheck(ConnectionTypes.ANTHROPIC, NOW);

    expect(second).toEqual(WAIT_FOR_A_QUEUED_CHECK);
    expect(await readRecheckProgress()).toEqual(inBackoff);
  });

  it("takes a request once the earlier check spent its attempts", async () => {
    await seed();
    const store = createConnectionStore(shared.handle);
    await store.requestRecheck(ConnectionTypes.ANTHROPIC, NOW);
    await shared.harness.raw(
      `update graphile_worker.jobs set attempts = max_attempts where key = '${RECHECK_KEY}'`,
    );

    const second = await store.requestRecheck(ConnectionTypes.ANTHROPIC, NOW);

    expect(second).toEqual({ outcome: RecheckOutcomes.QUEUED });
    expect(await readRecheckProgress()).toMatchObject([{ attempts: 0 }]);
  });

  it("queues nothing for a type with no key in use", async () => {
    await seed({ state: ConnectionStates.RETIRED });
    await savePending();
    const queuedBySave = await readCheckJobs();

    const request = await createConnectionStore(shared.handle).requestRecheck(
      ConnectionTypes.ANTHROPIC,
      NOW,
    );

    expect(request).toEqual({ outcome: RecheckOutcomes.NO_CONNECTION });
    expect(await readCheckJobs()).toEqual(queuedBySave);
  });

  it("queues nothing for a key checked under a minute ago", async () => {
    const checkedAgoMs = 20_000;
    await seed({ lastCheckAt: agoMs(checkedAgoMs) });

    const request = await createConnectionStore(shared.handle).requestRecheck(
      ConnectionTypes.ANTHROPIC,
      NOW,
    );

    expect(request).toEqual({
      outcome: RecheckOutcomes.TOO_SOON,
      retryAfterSeconds: 40,
    });
    expect(await readCheckJobs()).toEqual([]);
  });

  it("takes a request once the minute is up", async () => {
    await seed({ lastCheckAt: agoMs(CONNECTION_RECHECK_MIN_INTERVAL_MS) });

    const request = await createConnectionStore(shared.handle).requestRecheck(
      ConnectionTypes.ANTHROPIC,
      NOW,
    );

    expect(request.outcome).toBe(RecheckOutcomes.QUEUED);
  });
});

describe("removing a type's Connection", () => {
  it("retires the live row and deletes pending and rejected", async () => {
    const live = await seed({ setAt: EARLIER });
    await savePending({ secret: OTHER_SECRET });
    await seed({ state: ConnectionStates.REJECTED });
    const store = createConnectionStore(shared.handle);

    const removal = await store.remove(ConnectionTypes.ANTHROPIC);

    const retired = await findRow(live.id);
    expect(removal).toEqual({ retiredLive: true, deletedUnused: 2 });
    expect(await listStates()).toEqual(["anthropic:retired"]);
    expect(retired?.retiredAt).toBeInstanceOf(Date);
    expect(await openSealed(await store.findSealed(live.id))).toEqual({
      ok: true,
      value: SECRET,
    });
  });

  it("removes only the type it names", async () => {
    await seed({ type: ConnectionTypes.OPENAI });
    await seed();

    await createConnectionStore(shared.handle).remove(
      ConnectionTypes.ANTHROPIC,
    );

    expect(await listStates()).toEqual(["anthropic:retired", "openai:active"]);
  });

  it("finds nothing to remove where only retired rows are left", async () => {
    await seed({ state: ConnectionStates.RETIRED });

    const removal = await createConnectionStore(shared.handle).remove(
      ConnectionTypes.ANTHROPIC,
    );

    expect(removal).toEqual({ retiredLive: false, deletedUnused: 0 });
    expect(await listStates()).toEqual(["anthropic:retired"]);
  });

  it("leaves a removed pending row's check nothing to activate", async () => {
    const pending = await savePending();
    const store = createConnectionStore(shared.handle);
    await store.remove(ConnectionTypes.ANTHROPIC);

    const activated = await store.activate(pending.id);

    expect(activated).toBe(false);
    expect(await store.list()).toEqual([]);
  });
});

describe("purging retired Connections", () => {
  const NOW = new Date("2026-12-10T12:00:00.000Z");
  const JUST_INSIDE = new Date(
    NOW.getTime() - ConnectionLimits.RETIRED_RETENTION_MS + 1000,
  );
  const JUST_PAST = new Date(
    NOW.getTime() - ConnectionLimits.RETIRED_RETENTION_MS - 1000,
  );

  it("deletes only retired rows past the retention", async () => {
    const kept = await seed({
      state: ConnectionStates.RETIRED,
      retiredAt: JUST_INSIDE,
    });
    await seed({ state: ConnectionStates.RETIRED, retiredAt: JUST_PAST });

    const purged = await createConnectionStore(shared.handle).purgeRetired(NOW);

    const rows = await createConnectionStore(shared.handle).list();
    expect(purged).toBe(1);
    expect(rows.map((row) => row.id)).toEqual([kept.id]);
  });

  it("keeps every row that is not retired, however old", async () => {
    await seed({ state: ConnectionStates.ACTIVE, setAt: JUST_PAST });
    await seed({
      type: ConnectionTypes.OPENAI,
      state: ConnectionStates.REJECTED,
      setAt: JUST_PAST,
    });
    await savePending({ type: ConnectionTypes.OPENROUTER });

    const purged = await createConnectionStore(shared.handle).purgeRetired(NOW);

    expect(purged).toBe(0);
    expect(await listStates()).toHaveLength(3);
  });

  it("keeps a secret for 24 hours after it is retired", () => {
    expect(ConnectionLimits.RETIRED_RETENTION_MS).toBe(24 * 60 * 60 * 1000);
  });
});
