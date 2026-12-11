// Saving and removing a Connection over PGlite: what a save stores and
// queues, who may write, what a refused secret answers, and that nothing of
// a secret leaves in a response, an audit row or a log line.
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  ApiErrorCodes,
  ConnectionSecretBounds,
  SETTINGS_PASSPHRASE_HEADER,
  encodeSettingsPassphrase,
  type ConnectionView,
  type ConnectionsView,
} from "contract";
import {
  loadInstanceConfig,
  type LoadedInstanceConfig,
} from "generators/instance-config";
import { makeFakeGitHub } from "github/testing";
import { DEFAULT_SETTINGS_KEY_REF, type KeyProvider } from "persistence";
import { seedConnection, type SeedConnectionInput } from "persistence/testing";
import {
  AccessLevels,
  ConnectionStates,
  ConnectionTypes,
  QueueTasks,
  type ConnectionType,
} from "types";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createApp, type ApiApp, type AppDeps } from "../src/index";
import { createSettingsPassphrase } from "../src/instance-settings/settings-passphrase";
import { testLogging, type TestLogging } from "./logging";
import {
  KEY_REF,
  REVIEWER_ID,
  SAME_ORIGIN_HEADERS,
  SECRET,
  brandReviewerId,
  createKeyProvider,
} from "./fixtures";
import {
  buildFakeAuthDeps,
  buildFakeInstallationDeps,
} from "./reviewer-github";
import { seedApiToken, seedSignIn } from "./sign-in";
import { registerSharedPglite } from "./shared-pglite";

const ROOT = "/api/instance-settings/connections";
const OPERATOR_IDS: ReadonlySet<bigint> = new Set([BigInt(REVIEWER_ID)]);
const NOT_AN_OPERATOR = { id: 4100n, login: "cara" };
const SIXTEEN_MINUTES_MS = 16 * 60_000;
const PASSPHRASE = "correct horse battery";
const NEW_SECRET = "sk-ant-new-0123456789abcdefNEWK";
const OLD_SECRET = "sk-ant-old-0123456789abcdefOLDK";
const ANTHROPIC_ORIGIN = "https://api.anthropic.com";
const RETIRED_AT = new Date("2026-12-03T11:00:00.000Z");
const NOTION_TOKEN = "ntn_saved_0123456789abcdefNOTN";
const GITHUB_TOKEN = "github_pat_saved_0123456789GHUB";
const JIRA_TOKEN = "ATATT3x-saved-0123456789abcdefJIRA";
const JIRA_EMAIL = "ops@acme.example";
const JIRA_BODY = { secret: JIRA_TOKEN, email: JIRA_EMAIL, site: "acme" };
const GATEWAY_FILE = [
  "generator:",
  "  provider: openai",
  "  model: gpt-test",
  "  baseUrl: http://Gateway.internal:8080/v1",
].join("\n");

interface Write {
  readonly cookie: string;
  readonly type?: string;
  /** The host passphrase the request carries, encoded as the page sends it. */
  readonly passphrase?: string;
}

interface Save extends Write {
  readonly body?: unknown;
}

describe("saving and removing a Connection", () => {
  const harness = registerSharedPglite();
  const tempDirs: string[] = [];
  let kp: KeyProvider;
  let logging: TestLogging;

  beforeEach(() => {
    kp = createKeyProvider();
    logging = testLogging();
  });

  afterEach(() => {
    for (const dir of tempDirs.splice(0)) {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  function buildApp(overrides: Partial<AppDeps> = {}): ApiApp {
    const fake = makeFakeGitHub();
    return createApp({
      logger: logging.logger,
      handle: harness.handle,
      webhookSecret: SECRET,
      auth: buildFakeAuthDeps(kp, fake),
      operatorIds: OPERATOR_IDS,
      // The suite's key provider resolves one name, so Connections seal
      // under it; a suite that leaves this out has no settings key.
      settingsKeyRef: KEY_REF,
      ...buildFakeInstallationDeps(fake),
      ...overrides,
    });
  }

  function buildGuardedApp(): ApiApp {
    return buildApp({
      settingsPassphrase: createSettingsPassphrase(PASSPHRASE),
    });
  }

  function loadFile(contents: string): LoadedInstanceConfig {
    const dir = mkdtempSync(join(tmpdir(), "mergebrief-api-connections-"));
    tempDirs.push(dir);
    const path = join(dir, "mergebrief.config.yaml");
    writeFileSync(path, contents);
    const loaded = loadInstanceConfig(path);
    if (!loaded.ok) {
      throw new Error(loaded.error.issues.join("; "));
    }
    return loaded.value;
  }

  async function signInOperator(): Promise<string> {
    const { cookie } = await seedSignIn(harness.handle, kp);
    return cookie;
  }

  function buildHeaders(options: Write): Record<string, string> {
    const headers: Record<string, string> = {
      ...SAME_ORIGIN_HEADERS,
      Cookie: `__Host-mergebrief_session=${options.cookie}`,
      "content-type": "application/json",
    };
    if (options.passphrase !== undefined) {
      headers[SETTINGS_PASSPHRASE_HEADER] = encodeSettingsPassphrase(
        options.passphrase,
      );
    }
    return headers;
  }

  function save(app: ApiApp, options: Save) {
    const type = options.type ?? ConnectionTypes.ANTHROPIC;
    return app.request(`${ROOT}/${type}`, {
      method: "PUT",
      headers: buildHeaders(options),
      body: JSON.stringify(options.body ?? { secret: NEW_SECRET }),
    });
  }

  function remove(app: ApiApp, options: Write) {
    const type = options.type ?? ConnectionTypes.ANTHROPIC;
    return app.request(`${ROOT}/${type}`, {
      method: "DELETE",
      headers: buildHeaders(options),
    });
  }

  function seed(
    state: SeedConnectionInput["state"],
    type: ConnectionType = ConnectionTypes.ANTHROPIC,
  ) {
    const retired =
      state === ConnectionStates.RETIRED ? { retiredAt: RETIRED_AT } : {};
    return seedConnection(harness.handle, {
      type,
      state,
      secret: OLD_SECRET,
      keyProvider: kp,
      keyRef: KEY_REF,
      ...retired,
    });
  }

  function readRows(): Promise<Record<string, unknown>[]> {
    return harness.raw(
      `select id, type, host, state, sealed_secret, key_ref, last_four,
              set_by::text as set_by
         from connection
        order by set_at, id`,
    );
  }

  async function readStates(): Promise<string[]> {
    const rows = await readRows();
    return rows.map((row) => String(row["state"])).toSorted();
  }

  function readCheckJobs(): Promise<Record<string, unknown>[]> {
    return harness.raw(
      `select payload, key from graphile_worker.jobs
        where task_identifier = '${QueueTasks.CHECK_CONNECTION}'`,
    );
  }

  function readAuditRows(): Promise<Record<string, unknown>[]> {
    return harness.raw(
      `select operation, outcome, target_type,
              metadata->>'setting' as setting,
              metadata->>'entry_key' as entry_key,
              metadata->>'change' as change,
              metadata->>'reason' as reason
         from audit_log
        where operation like '%-connection'
        order by id`,
    );
  }

  async function readCode(res: Response): Promise<unknown> {
    const body: unknown = await res.json();
    if (typeof body !== "object" || body === null) {
      return undefined;
    }
    return "code" in body ? body.code : undefined;
  }

  async function expectNothingStored(): Promise<void> {
    expect(await readRows()).toEqual([]);
    expect(await readCheckJobs()).toEqual([]);
  }

  describe("what a save stores", () => {
    it("seals the secret as the type's pending row", async () => {
      const res = await save(buildApp(), { cookie: await signInOperator() });

      expect(res.status).toBe(202);
      expect(await readRows()).toEqual([
        {
          id: expect.any(String),
          type: ConnectionTypes.ANTHROPIC,
          host: ANTHROPIC_ORIGIN,
          state: ConnectionStates.PENDING,
          sealed_secret: expect.stringMatching(/^v1\./),
          key_ref: KEY_REF,
          last_four: "NEWK",
          set_by: String(REVIEWER_ID),
        },
      ]);
    });

    it("answers the row with nothing of the secret past four", async () => {
      const res = await save(buildApp(), { cookie: await signInOperator() });
      const view = (await res.json()) as ConnectionView;
      const [row] = await readRows();

      expect(view).toEqual({
        id: row?.["id"],
        type: ConnectionTypes.ANTHROPIC,
        host: ANTHROPIC_ORIGIN,
        state: ConnectionStates.PENDING,
        lastFour: "NEWK",
        setBy: String(REVIEWER_ID),
        setAt: expect.any(String),
      });
      expect(res.headers.get("cache-control")).toBe("no-store");
    });

    it("queues one check whose payload holds only the row's id", async () => {
      await save(buildApp(), { cookie: await signInOperator() });
      const [row] = await readRows();

      expect(await readCheckJobs()).toEqual([
        {
          payload: { connection_id: row?.["id"] },
          key: `check-connection:${String(row?.["id"])}`,
        },
      ]);
    });

    it("stores the secret without the space a paste left around it", async () => {
      const res = await save(buildApp(), {
        cookie: await signInOperator(),
        body: { secret: `  ${NEW_SECRET}\n` },
      });
      const [row] = await readRows();

      expect(res.status).toBe(202);
      expect(row?.["last_four"]).toBe("NEWK");
    });

    it("seals for the origin the file's base URL names", async () => {
      const app = buildApp({ instanceConfig: loadFile(GATEWAY_FILE) });
      const cookie = await signInOperator();

      await save(app, { cookie, type: ConnectionTypes.OPENAI });
      await save(app, { cookie, type: ConnectionTypes.ANTHROPIC });
      const rows = await readRows();

      expect(rows.map((row) => [row["type"], row["host"]])).toEqual([
        [ConnectionTypes.OPENAI, "http://gateway.internal:8080"],
        [ConnectionTypes.ANTHROPIC, ANTHROPIC_ORIGIN],
      ]);
    });

    it("leaves the key in use alone and replaces a waiting one", async () => {
      const live = await seed(ConnectionStates.ACTIVE);
      await seed(ConnectionStates.PENDING);
      await seed(ConnectionStates.REJECTED);

      await save(buildApp(), { cookie: await signInOperator() });
      const rows = await readRows();

      expect(rows.map((row) => [row["state"], row["last_four"]])).toEqual([
        [ConnectionStates.ACTIVE, "OLDK"],
        [ConnectionStates.PENDING, "NEWK"],
      ]);
      expect(rows[0]?.["id"]).toBe(live.id);
    });

    it("keeps another type's rows", async () => {
      await seed(ConnectionStates.PENDING, ConnectionTypes.OPENAI);

      await save(buildApp(), { cookie: await signInOperator() });

      expect(await readStates()).toEqual([
        ConnectionStates.PENDING,
        ConnectionStates.PENDING,
      ]);
    });
  });

  describe("what a save's audit row holds", () => {
    it("records connected for a type with no key in use", async () => {
      await save(buildApp(), { cookie: await signInOperator() });

      expect(await readAuditRows()).toEqual([
        {
          operation: "save-connection",
          outcome: "ok",
          target_type: "connection",
          setting: "connections",
          entry_key: ConnectionTypes.ANTHROPIC,
          change: "connected",
          reason: null,
        },
      ]);
    });

    it("records replaced for a type with a key in use", async () => {
      await seed(ConnectionStates.FAILING);

      await save(buildApp(), { cookie: await signInOperator() });

      expect(await readAuditRows()).toMatchObject([
        { operation: "save-connection", outcome: "ok", change: "replaced" },
      ]);
    });

    it("records the save with private-write audit rows off", async () => {
      const app = buildApp({ audit: { privateWrites: false } });

      await save(app, { cookie: await signInOperator() });

      expect(await readAuditRows()).toMatchObject([
        { operation: "save-connection", change: "connected" },
      ]);
    });

    it("records a refused save's type and no change", async () => {
      const later = buildApp({
        now: () => new Date(Date.now() + SIXTEEN_MINUTES_MS),
      });

      await save(later, { cookie: await signInOperator() });

      expect(await readAuditRows()).toEqual([
        {
          operation: "save-connection",
          outcome: "denied",
          target_type: "connection",
          setting: "connections",
          entry_key: ConnectionTypes.ANTHROPIC,
          change: null,
          reason: ApiErrorCodes.SIGN_IN_TOO_OLD,
        },
      ]);
    });
  });

  describe("who may save", () => {
    it("answers 401 without a session", async () => {
      const res = await buildApp().request(`${ROOT}/anthropic`, {
        method: "PUT",
        headers: { ...SAME_ORIGIN_HEADERS, "content-type": "application/json" },
        body: JSON.stringify({ secret: NEW_SECRET }),
      });

      expect(res.status).toBe(401);
      await expectNothingStored();
    });

    it("refuses an Operator's API token with 403 human-only", async () => {
      const token = await seedApiToken(
        harness.handle,
        kp,
        AccessLevels.EXTERNAL_WRITE,
      );

      const res = await buildApp().request(`${ROOT}/anthropic`, {
        method: "PUT",
        headers: {
          Authorization: `Bearer ${token}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({ secret: NEW_SECRET }),
      });

      expect(res.status).toBe(403);
      expect(await readCode(res)).toBe(ApiErrorCodes.HUMAN_ONLY);
      await expectNothingStored();
    });

    it("refuses a signed-in person who is no Operator", async () => {
      const { cookie } = await seedSignIn(harness.handle, kp, {
        reviewer: {
          id: brandReviewerId(NOT_AN_OPERATOR.id),
          login: NOT_AN_OPERATOR.login,
        },
      });

      const res = await save(buildApp(), { cookie });

      expect(res.status).toBe(403);
      expect(await readCode(res)).toBe(ApiErrorCodes.OPERATOR_ONLY);
      await expectNothingStored();
    });

    it("refuses a sign-in older than 15 minutes", async () => {
      const cookie = await signInOperator();
      const later = buildApp({
        now: () => new Date(Date.now() + SIXTEEN_MINUTES_MS),
      });

      const res = await save(later, { cookie });

      expect(res.status).toBe(403);
      expect(await readCode(res)).toBe(ApiErrorCodes.SIGN_IN_TOO_OLD);
      await expectNothingStored();
    });

    it("asks for the host passphrase when the instance sets one", async () => {
      const res = await save(buildGuardedApp(), {
        cookie: await signInOperator(),
      });

      expect(res.status).toBe(403);
      expect(await readCode(res)).toBe(
        ApiErrorCodes.SETTINGS_PASSPHRASE_REQUIRED,
      );
      await expectNothingStored();
    });

    it("refuses a wrong host passphrase and counts the try", async () => {
      const res = await save(buildGuardedApp(), {
        cookie: await signInOperator(),
        passphrase: "guess",
      });
      const lock = await harness.raw(
        "select wrong_tries from settings_passphrase_lock",
      );

      expect(res.status).toBe(403);
      expect(await readCode(res)).toBe(ApiErrorCodes.SETTINGS_PASSPHRASE_WRONG);
      expect(lock).toEqual([{ wrong_tries: 1 }]);
      await expectNothingStored();
    });

    it("saves with the right host passphrase", async () => {
      const res = await save(buildGuardedApp(), {
        cookie: await signInOperator(),
        passphrase: PASSPHRASE,
      });

      expect(res.status).toBe(202);
      expect(await readStates()).toEqual([ConnectionStates.PENDING]);
    });

    it("counts no passphrase try for a sign-in that is too old", async () => {
      const cookie = await signInOperator();
      const later = buildApp({
        settingsPassphrase: createSettingsPassphrase(PASSPHRASE),
        now: () => new Date(Date.now() + SIXTEEN_MINUTES_MS),
      });

      const res = await save(later, { cookie, passphrase: "guess" });
      const lock = await harness.raw(
        "select wrong_tries from settings_passphrase_lock",
      );

      expect(await readCode(res)).toBe(ApiErrorCodes.SIGN_IN_TOO_OLD);
      expect(lock.map((row) => row["wrong_tries"])).not.toContain(1);
    });
  });

  describe("a secret the save refuses", () => {
    const TOO_SHORT = "k".repeat(ConnectionSecretBounds.MIN_LENGTH - 1);
    const TOO_LONG = "k".repeat(ConnectionSecretBounds.MAX_LENGTH + 1);
    const SPLIT = "sk-ant-new-01234 56789abcdefNEWK";

    it.each([
      ["shorter than 16 characters", TOO_SHORT],
      ["longer than 512 characters", TOO_LONG],
      ["with a space inside it", SPLIT],
    ])("refuses a secret %s without repeating it", async (_name, secret) => {
      const res = await save(buildApp(), {
        cookie: await signInOperator(),
        body: { secret },
      });
      const body = await res.text();

      expect(res.status).toBe(400);
      expect(body).toContain(ApiErrorCodes.CONNECTION_SECRET_INVALID);
      expect(body).not.toContain(secret);
      await expectNothingStored();
    });

    it("refuses a bad secret before it tries the passphrase", async () => {
      const res = await save(buildGuardedApp(), {
        cookie: await signInOperator(),
        body: { secret: TOO_SHORT },
        passphrase: "guess",
      });
      const lock = await harness.raw(
        "select wrong_tries from settings_passphrase_lock",
      );

      expect(await readCode(res)).toBe(ApiErrorCodes.CONNECTION_SECRET_INVALID);
      expect(lock.map((row) => row["wrong_tries"])).not.toContain(1);
    });

    it.each([
      ["no secret", {}],
      ["a secret that is no text", { secret: 1234567890123456 }],
      ["a field the save does not know", { secret: NEW_SECRET, host: "x" }],
    ])(
      "answers 400 invalid-request for a body with %s",
      async (_name, body) => {
        const res = await save(buildApp(), {
          cookie: await signInOperator(),
          body,
        });
        const text = await res.text();

        expect(res.status).toBe(400);
        expect(text).toContain(ApiErrorCodes.INVALID_REQUEST);
        expect(text).not.toContain(NEW_SECRET);
        await expectNothingStored();
      },
    );

    it("answers 404 for a type the instance does not know", async () => {
      const res = await save(buildApp(), {
        cookie: await signInOperator(),
        type: "mistral",
      });

      expect(res.status).toBe(404);
      await expectNothingStored();
    });
  });

  describe("an instance with no settings key", () => {
    it("refuses the save and stores nothing", async () => {
      const app = buildApp({ settingsKeyRef: DEFAULT_SETTINGS_KEY_REF });

      const res = await save(app, { cookie: await signInOperator() });

      expect(res.status).toBe(500);
      expect(await readCode(res)).toBe(ApiErrorCodes.SETTINGS_KEY_UNAVAILABLE);
      await expectNothingStored();
    });

    it("names the variable in the log and never in the answer", async () => {
      const app = buildApp({ settingsKeyRef: DEFAULT_SETTINGS_KEY_REF });

      const res = await save(app, { cookie: await signInOperator() });
      const body = await res.text();
      const failures = logging
        .lines()
        .filter((line) => line["evt"] === "connection.seal.fail");

      expect(body).not.toContain(DEFAULT_SETTINGS_KEY_REF);
      expect(failures).toMatchObject([
        {
          connectionType: ConnectionTypes.ANTHROPIC,
          keyRef: DEFAULT_SETTINGS_KEY_REF,
          code: "key-unavailable",
        },
      ]);
    });

    it("records the refused save as failed", async () => {
      const app = buildApp({ settingsKeyRef: DEFAULT_SETTINGS_KEY_REF });

      await save(app, { cookie: await signInOperator() });

      expect(await readAuditRows()).toMatchObject([
        {
          operation: "save-connection",
          outcome: "failed",
          change: null,
          reason: ApiErrorCodes.SETTINGS_KEY_UNAVAILABLE,
        },
      ]);
    });
  });

  describe("removing a Connection", () => {
    it("retires the key in use and deletes the waiting rows", async () => {
      const live = await seed(ConnectionStates.ACTIVE);
      await seed(ConnectionStates.PENDING);
      await seed(ConnectionStates.REJECTED);
      await seed(ConnectionStates.ACTIVE, ConnectionTypes.OPENAI);

      const res = await remove(buildApp(), { cookie: await signInOperator() });
      const view = (await res.json()) as ConnectionsView;

      expect(res.status).toBe(200);
      expect(res.headers.get("cache-control")).toBe("no-store");
      expect(
        view.connections.map((row) => [row.type, row.state, row.id]),
      ).toEqual([
        [ConnectionTypes.ANTHROPIC, ConnectionStates.RETIRED, live.id],
        [ConnectionTypes.OPENAI, ConnectionStates.ACTIVE, expect.any(String)],
      ]);
      expect(view.connections[0]?.retiredAt).toEqual(expect.any(String));
    });

    it("keeps the retired secret sealed for the guard", async () => {
      await seed(ConnectionStates.FAILING);

      await remove(buildApp(), { cookie: await signInOperator() });

      expect(await readRows()).toMatchObject([
        {
          state: ConnectionStates.RETIRED,
          sealed_secret: expect.stringMatching(/^v1\./),
        },
      ]);
    });

    it("removes a key that is still waiting for its check", async () => {
      await seed(ConnectionStates.PENDING);

      const res = await remove(buildApp(), { cookie: await signInOperator() });

      expect(res.status).toBe(200);
      expect(await readRows()).toEqual([]);
    });

    it("records removed with the type", async () => {
      await seed(ConnectionStates.ACTIVE);

      await remove(buildApp({ audit: { privateWrites: false } }), {
        cookie: await signInOperator(),
      });

      expect(await readAuditRows()).toEqual([
        {
          operation: "remove-connection",
          outcome: "ok",
          target_type: "connection",
          setting: "connections",
          entry_key: ConnectionTypes.ANTHROPIC,
          change: "removed",
          reason: null,
        },
      ]);
    });

    it("answers 404 for a type that holds nothing to remove", async () => {
      await seed(ConnectionStates.RETIRED);
      await seed(ConnectionStates.ACTIVE, ConnectionTypes.OPENAI);

      const res = await remove(buildApp(), { cookie: await signInOperator() });

      expect(res.status).toBe(404);
      expect(await readStates()).toEqual([
        ConnectionStates.ACTIVE,
        ConnectionStates.RETIRED,
      ]);
      expect(await readAuditRows()).toMatchObject([
        { operation: "remove-connection", outcome: "denied", change: null },
      ]);
    });

    it("answers 404 for a type the instance does not know", async () => {
      const res = await remove(buildApp(), {
        cookie: await signInOperator(),
        type: "mistral",
      });

      expect(res.status).toBe(404);
    });

    it("refuses a sign-in older than 15 minutes", async () => {
      await seed(ConnectionStates.ACTIVE);
      const cookie = await signInOperator();
      const later = buildApp({
        now: () => new Date(Date.now() + SIXTEEN_MINUTES_MS),
      });

      const res = await remove(later, { cookie });

      expect(res.status).toBe(403);
      expect(await readCode(res)).toBe(ApiErrorCodes.SIGN_IN_TOO_OLD);
      expect(await readStates()).toEqual([ConnectionStates.ACTIVE]);
    });

    it("asks for the host passphrase when the instance sets one", async () => {
      await seed(ConnectionStates.ACTIVE);
      const app = buildGuardedApp();
      const cookie = await signInOperator();

      const without = await remove(app, { cookie });
      const wrong = await remove(app, { cookie, passphrase: "guess" });
      const kept = await readStates();
      const right = await remove(app, { cookie, passphrase: PASSPHRASE });

      expect(await readCode(without)).toBe(
        ApiErrorCodes.SETTINGS_PASSPHRASE_REQUIRED,
      );
      expect(await readCode(wrong)).toBe(
        ApiErrorCodes.SETTINGS_PASSPHRASE_WRONG,
      );
      expect(kept).toEqual([ConnectionStates.ACTIVE]);
      expect(right.status).toBe(200);
      expect(await readStates()).toEqual([ConnectionStates.RETIRED]);
    });

    it("refuses an API token and a person who is no Operator", async () => {
      await seed(ConnectionStates.ACTIVE);
      const token = await seedApiToken(
        harness.handle,
        kp,
        AccessLevels.EXTERNAL_WRITE,
      );
      const { cookie } = await seedSignIn(harness.handle, kp, {
        reviewer: {
          id: brandReviewerId(NOT_AN_OPERATOR.id),
          login: NOT_AN_OPERATOR.login,
        },
      });
      const app = buildApp();

      const byToken = await app.request(`${ROOT}/anthropic`, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${token}` },
      });
      const byOther = await remove(app, { cookie });

      expect(await readCode(byToken)).toBe(ApiErrorCodes.HUMAN_ONLY);
      expect(await readCode(byOther)).toBe(ApiErrorCodes.OPERATOR_ONLY);
      expect(await readStates()).toEqual([ConnectionStates.ACTIVE]);
    });
  });

  describe("the URL fallback token's Connection", () => {
    it("seals the token for GitHub's API and queues its check", async () => {
      const res = await save(buildApp(), {
        cookie: await signInOperator(),
        type: ConnectionTypes.GITHUB,
        body: { secret: GITHUB_TOKEN },
      });
      const [row] = await readRows();

      expect(res.status).toBe(202);
      expect(row).toMatchObject({
        type: ConnectionTypes.GITHUB,
        host: "https://api.github.com",
        state: ConnectionStates.PENDING,
        last_four: "GHUB",
      });
      expect(await readCheckJobs()).toHaveLength(1);
    });

    it("refuses a token save with a site with invalid-request", async () => {
      const res = await save(buildApp(), {
        cookie: await signInOperator(),
        type: ConnectionTypes.GITHUB,
        body: { secret: GITHUB_TOKEN, site: "acme" },
      });

      expect(res.status).toBe(400);
      expect(await readCode(res)).toBe(ApiErrorCodes.INVALID_REQUEST);
      await expectNothingStored();
    });

    it("asks for the host passphrase for a token save", async () => {
      const res = await save(buildGuardedApp(), {
        cookie: await signInOperator(),
        type: ConnectionTypes.GITHUB,
        body: { secret: GITHUB_TOKEN },
      });

      expect(res.status).toBe(403);
      expect(await readCode(res)).toBe(
        ApiErrorCodes.SETTINGS_PASSPHRASE_REQUIRED,
      );
      await expectNothingStored();
    });

    it("retires the token in use on remove", async () => {
      await seed(ConnectionStates.ACTIVE, ConnectionTypes.GITHUB);

      const res = await remove(buildApp(), {
        cookie: await signInOperator(),
        type: ConnectionTypes.GITHUB,
      });

      expect(res.status).toBe(200);
      expect(await readStates()).toEqual([ConnectionStates.RETIRED]);
    });
  });

  describe("a Notion or Jira Connection", () => {
    it("seals a Notion token for Notion's API", async () => {
      const res = await save(buildApp(), {
        cookie: await signInOperator(),
        type: ConnectionTypes.NOTION,
        body: { secret: NOTION_TOKEN },
      });
      const [row] = await readRows();

      expect(res.status).toBe(202);
      expect(row).toMatchObject({
        type: ConnectionTypes.NOTION,
        host: "https://api.notion.com",
        state: ConnectionStates.PENDING,
        last_four: "NOTN",
      });
      expect(await readCheckJobs()).toHaveLength(1);
    });

    it("seals a Jira account for its site, lowercased", async () => {
      const res = await save(buildApp(), {
        cookie: await signInOperator(),
        type: ConnectionTypes.JIRA,
        body: { ...JIRA_BODY, site: " Acme " },
      });
      const view = (await res.json()) as ConnectionView;
      const [row] = await readRows();

      expect(res.status).toBe(202);
      expect(row).toMatchObject({
        type: ConnectionTypes.JIRA,
        host: "https://acme.atlassian.net",
        state: ConnectionStates.PENDING,
        last_four: "JIRA",
      });
      expect(view).toMatchObject({
        type: ConnectionTypes.JIRA,
        host: "https://acme.atlassian.net",
        site: "acme",
        lastFour: "JIRA",
      });
      expect(await readCheckJobs()).toHaveLength(1);
    });

    it("answers no site on a row of another type", async () => {
      const res = await save(buildApp(), {
        cookie: await signInOperator(),
        type: ConnectionTypes.NOTION,
        body: { secret: NOTION_TOKEN },
      });

      expect(await res.json()).not.toHaveProperty("site");
    });

    it.each([
      ["a whole host", "acme.atlassian.net"],
      ["another domain", "evil.example"],
      ["a scheme", "https://acme"],
      ["a path", "acme/rest/api"],
      ["a port", "acme:8443"],
      ["a user part", "me@evil.example"],
      ["an address", "127.0.0.1"],
      ["a percent escape", "acme%2eevil"],
      ["a label of 64 characters", "a".repeat(64)],
      ["an empty site", ""],
    ])(
      "refuses a Jira site that is %s with connection-site-invalid",
      async (_name, site) => {
        const res = await save(buildGuardedApp(), {
          cookie: await signInOperator(),
          type: ConnectionTypes.JIRA,
          body: { ...JIRA_BODY, site },
        });
        const text = await res.text();

        expect(res.status).toBe(400);
        expect(text).toContain(ApiErrorCodes.CONNECTION_SITE_INVALID);
        expect(text).not.toContain(JIRA_TOKEN);
        await expectNothingStored();
      },
    );

    it.each([
      ["no at sign", "ops.acme.example"],
      ["a space inside", "ops @acme.example"],
      ["an empty email", ""],
    ])(
      "refuses a Jira email with %s with connection-email-invalid",
      async (_name, email) => {
        const res = await save(buildApp(), {
          cookie: await signInOperator(),
          type: ConnectionTypes.JIRA,
          body: { ...JIRA_BODY, email },
        });

        expect(res.status).toBe(400);
        expect(await readCode(res)).toBe(
          ApiErrorCodes.CONNECTION_EMAIL_INVALID,
        );
        await expectNothingStored();
      },
    );

    it.each([
      [
        "a Jira save with no site",
        ConnectionTypes.JIRA,
        { secret: JIRA_TOKEN, email: JIRA_EMAIL },
      ],
      [
        "a Jira save with no email",
        ConnectionTypes.JIRA,
        { secret: JIRA_TOKEN, site: "acme" },
      ],
      [
        "a Notion save with a site",
        ConnectionTypes.NOTION,
        { secret: NOTION_TOKEN, site: "acme" },
      ],
      [
        "a provider save with an email",
        ConnectionTypes.ANTHROPIC,
        { secret: NEW_SECRET, email: JIRA_EMAIL },
      ],
    ])("refuses %s with invalid-request", async (_name, type, body) => {
      const res = await save(buildApp(), {
        cookie: await signInOperator(),
        type,
        body,
      });

      expect(res.status).toBe(400);
      expect(await readCode(res)).toBe(ApiErrorCodes.INVALID_REQUEST);
      await expectNothingStored();
    });

    it("asks for the host passphrase for a Jira save", async () => {
      const res = await save(buildGuardedApp(), {
        cookie: await signInOperator(),
        type: ConnectionTypes.JIRA,
        body: JIRA_BODY,
      });

      expect(res.status).toBe(403);
      expect(await readCode(res)).toBe(
        ApiErrorCodes.SETTINGS_PASSPHRASE_REQUIRED,
      );
      await expectNothingStored();
    });

    it("retires a Notion token in use on remove", async () => {
      await seed(ConnectionStates.ACTIVE, ConnectionTypes.NOTION);

      const res = await remove(buildApp(), {
        cookie: await signInOperator(),
        type: ConnectionTypes.NOTION,
      });

      expect(res.status).toBe(200);
      expect(await readStates()).toEqual([ConnectionStates.RETIRED]);
    });

    it("keeps the Jira token, email and sealed text out of every answer", async () => {
      const app = buildApp();
      const cookie = await signInOperator();

      const saved = await save(app, {
        cookie,
        type: ConnectionTypes.JIRA,
        body: JIRA_BODY,
      });
      const savedBody = await saved.text();
      const [row] = await readRows();
      const read = await app.request(ROOT, {
        headers: buildHeaders({ cookie }),
      });
      const readBody = await read.text();
      const audit = JSON.stringify(
        await harness.raw("select row_to_json(audit_log)::text from audit_log"),
      );
      const logged = JSON.stringify(logging.lines());
      const jobs = JSON.stringify(await readCheckJobs());

      for (const text of [savedBody, readBody, audit, logged, jobs]) {
        expect(text).not.toContain(JIRA_TOKEN);
        expect(text).not.toContain(JIRA_EMAIL);
        expect(text).not.toContain(String(row?.["sealed_secret"]));
      }
    });
  });

  describe("what leaves the instance", () => {
    it("keeps the secret and its sealed text out of every answer", async () => {
      await seed(ConnectionStates.ACTIVE);
      const app = buildApp();
      const cookie = await signInOperator();

      const saved = await save(app, { cookie });
      const savedBody = await saved.text();
      const sealed = (await readRows()).map((row) =>
        String(row["sealed_secret"]),
      );
      const removed = await remove(app, { cookie });
      const removedBody = await removed.text();
      const audit = JSON.stringify(
        await harness.raw("select row_to_json(audit_log)::text from audit_log"),
      );
      const logged = JSON.stringify(logging.lines());
      const jobs = JSON.stringify(await readCheckJobs());

      expect(sealed).toHaveLength(2);
      for (const text of [savedBody, removedBody, audit, logged, jobs]) {
        expect(text).not.toContain(NEW_SECRET);
        expect(text).not.toContain(OLD_SECRET);
        expect(text).not.toContain(KEY_REF);
        for (const sealedText of sealed) {
          expect(text).not.toContain(sealedText);
        }
      }
      expect(savedBody).not.toMatch(/sealed|keyRef|key_ref|secret/i);
      expect(removedBody).not.toMatch(/sealed|keyRef|key_ref|secret/i);
    });
  });
});
