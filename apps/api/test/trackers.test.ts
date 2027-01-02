// The instance's trackers over PGlite: one stored entry per board, read,
// added, changed and removed by an Operator. Each entry is judged by the
// file's own schema and the list by the file's rules across entries, before
// any rule that could cost a passphrase try.
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  ApiErrorCodes,
  SETTINGS_PASSPHRASE_HEADER,
  TrackerQueryKeys,
  encodeSettingsPassphrase,
  type TrackerSavedResponse,
  type TrackersView,
} from "contract";
import {
  loadInstanceConfig,
  type LoadedInstanceConfig,
} from "generators/instance-config";
import { makeFakeGitHub } from "github/testing";
import {
  createConnectionStore,
  createInstanceSettingsStore,
  formatJiraCredential,
  type KeyProvider,
} from "persistence";
import { seedConnection } from "persistence/testing";
import {
  AccessLevels,
  ConnectionStates,
  TrackerConnectionTypes,
  type ConnectionState,
  type TrackerConnectionType,
  InstanceConfigKeys,
} from "types";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createApp, type ApiApp, type AppDeps } from "../src/index";
import { createSettingsPassphrase } from "../src/instance-settings/settings-passphrase";
import { testLogger } from "./logging";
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

const PATH = "/api/instance-settings/trackers";
const LIST_KEY = InstanceConfigKeys.TRACKERS;
const OPERATOR_IDS: ReadonlySet<bigint> = new Set([BigInt(REVIEWER_ID)]);
const PASSPHRASE = "correct horse battery";
const NOT_AN_OPERATOR = { id: 4100n, login: "cara" };
const DATABASE_ID = "c".repeat(32);
const NOTION = { kind: "notion", keyPrefix: "ACME", databaseId: DATABASE_ID };
const JIRA = { kind: "jira", projectKeys: ["OPS"] };
const GITHUB = { kind: "github", issuesRepo: "acme/tracker" };

const SIBLING_REPOS_FILE =
  "trackers:\n  - kind: github\n    siblingRepos: true\n";

describe("the instance's trackers", () => {
  const harness = registerSharedPglite();
  const tempDirs: string[] = [];
  let kp: KeyProvider;

  beforeEach(() => {
    kp = createKeyProvider();
  });

  afterEach(() => {
    for (const dir of tempDirs.splice(0)) {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  function loadFileConfig(contents: string): LoadedInstanceConfig {
    const dir = mkdtempSync(join(tmpdir(), "mergebrief-api-trackers-"));
    tempDirs.push(dir);
    const path = join(dir, "mergebrief.config.yaml");
    writeFileSync(path, contents);
    const loaded = loadInstanceConfig(path);
    if (!loaded.ok) {
      throw new Error("the test config file does not load");
    }
    return loaded.value;
  }

  function buildApp(overrides: Partial<AppDeps> = {}): ApiApp {
    const fake = makeFakeGitHub();
    return createApp({
      logger: testLogger(),
      handle: harness.handle,
      webhookSecret: SECRET,
      auth: buildFakeAuthDeps(kp, fake),
      operatorIds: OPERATOR_IDS,
      ...buildFakeInstallationDeps(fake),
      ...overrides,
    });
  }

  function buildGuardedApp(): ApiApp {
    return buildApp({
      settingsPassphrase: createSettingsPassphrase(PASSPHRASE),
    });
  }

  async function seedTrackerConnection(
    type: TrackerConnectionType,
    state: ConnectionState = ConnectionStates.ACTIVE,
  ): Promise<void> {
    const isJira = type === TrackerConnectionTypes.JIRA;
    const token = "tracker-token-0123456789";
    await seedConnection(harness.handle, {
      type,
      state,
      host: isJira ? "https://acme.atlassian.net" : "https://api.notion.com",
      secret: isJira
        ? formatJiraCredential({ email: "ops@acme.example", token })
        : token,
      keyProvider: kp,
      keyRef: KEY_REF,
    });
  }

  async function readRevision(): Promise<string> {
    const store = createInstanceSettingsStore(harness.handle);
    return String(await store.readRevision());
  }

  async function readStoredKeys(): Promise<string[]> {
    const reading = await createInstanceSettingsStore(harness.handle).read();
    return (reading.entries.get(LIST_KEY) ?? []).map((entry) => entry.entryKey);
  }

  async function readCode(res: Response): Promise<unknown> {
    const body: unknown = await res.json();
    if (typeof body !== "object" || body === null) {
      return undefined;
    }
    return "code" in body ? body.code : undefined;
  }

  async function readAuditRows(): Promise<Record<string, unknown>[]> {
    return harness.raw(
      `select outcome, target_type, target_id::text as target_id,
              metadata->>'setting' as setting,
              metadata->>'entry_key' as entry_key
         from audit_log
        where metadata->>'setting' = $1
        order by id`,
      [LIST_KEY],
    );
  }

  async function readWrongTries(): Promise<unknown[]> {
    const rows = await harness.raw(
      "select wrong_tries from settings_passphrase_lock",
    );
    return rows.map((row) => row["wrong_tries"]);
  }

  async function sendAs(
    app: ApiApp,
    request: {
      readonly method: string;
      readonly path?: string;
      readonly body?: unknown;
      readonly passphrase?: string;
      readonly cookie?: string;
    },
  ): Promise<Response> {
    const cookie =
      request.cookie ?? (await seedSignIn(harness.handle, kp)).cookie;
    const headers: Record<string, string> = {
      ...SAME_ORIGIN_HEADERS,
      Cookie: `__Host-mergebrief_session=${cookie}`,
      "content-type": "application/json",
    };
    if (request.passphrase !== undefined) {
      headers[SETTINGS_PASSPHRASE_HEADER] = encodeSettingsPassphrase(
        request.passphrase,
      );
    }
    const init: RequestInit = { method: request.method, headers };
    if (request.body !== undefined) {
      init.body = JSON.stringify(request.body);
    }
    return app.request(request.path ?? PATH, init);
  }

  async function addTracker(
    app: ApiApp,
    tracker: unknown,
    passphrase?: string,
  ): Promise<Response> {
    const body = { tracker, readRevision: await readRevision() };
    return passphrase === undefined
      ? sendAs(app, { method: "POST", body })
      : sendAs(app, { method: "POST", body, passphrase });
  }

  async function addStored(tracker: unknown): Promise<string> {
    const res = await addTracker(buildApp(), tracker);
    const body = (await res.json()) as TrackerSavedResponse;
    return body.entry.id;
  }

  async function changeTracker(
    app: ApiApp,
    entryId: string,
    tracker: unknown,
    passphrase?: string,
  ): Promise<Response> {
    const body = { tracker, readRevision: await readRevision() };
    const path = `${PATH}/${entryId}`;
    return passphrase === undefined
      ? sendAs(app, { method: "PUT", path, body })
      : sendAs(app, { method: "PUT", path, body, passphrase });
  }

  async function removeTracker(
    app: ApiApp,
    entryId: string,
    readAt?: string,
  ): Promise<Response> {
    const revision = readAt ?? (await readRevision());
    const query = `${TrackerQueryKeys.READ_REVISION}=${revision}`;
    return sendAs(app, {
      method: "DELETE",
      path: `${PATH}/${entryId}?${query}`,
    });
  }

  describe("reading", () => {
    it("answers each entry with its id, the revision and applied siblingRepos", async () => {
      const instanceConfig = loadFileConfig(SIBLING_REPOS_FILE);
      const app = buildApp({ instanceConfig });
      const id = await addStored(GITHUB);

      const res = await sendAs(app, { method: "GET" });
      const view = (await res.json()) as TrackersView;

      expect(res.status).toBe(200);
      expect(view).toEqual({
        revision: await readRevision(),
        entries: [{ id, tracker: GITHUB }],
        siblingRepos: true,
      });
      expect(res.headers.get("cache-control")).toBe("no-store");
    });

    it("answers siblingRepos off while no GitHub tracker is stored", async () => {
      const instanceConfig = loadFileConfig(SIBLING_REPOS_FILE);

      const res = await sendAs(buildApp({ instanceConfig }), { method: "GET" });

      expect(((await res.json()) as TrackersView).siblingRepos).toBe(false);
    });

    it("refuses a signed-in person who is no Operator", async () => {
      const { cookie } = await seedSignIn(harness.handle, kp, {
        reviewer: {
          id: brandReviewerId(NOT_AN_OPERATOR.id),
          login: NOT_AN_OPERATOR.login,
        },
      });

      const res = await sendAs(buildApp(), { method: "GET", cookie });

      expect(res.status).toBe(403);
      expect(await readCode(res)).toBe(ApiErrorCodes.OPERATOR_ONLY);
    });
  });

  describe("adding", () => {
    it("stores a GitHub entry and answers it with its id and the revision", async () => {
      const res = await addTracker(buildApp(), GITHUB);
      const body = (await res.json()) as TrackerSavedResponse;

      expect(res.status).toBe(201);
      expect(body).toEqual({
        revision: await readRevision(),
        entry: { id: body.entry.id, tracker: GITHUB },
      });
      expect(await readStoredKeys()).toEqual(["github"]);
    });

    it("stores a Notion entry in the file's form with an active Connection", async () => {
      await seedTrackerConnection(TrackerConnectionTypes.NOTION);
      const dashed = "cccccccc-cccc-cccc-cccc-cccccccccccc";

      const res = await addTracker(buildApp(), {
        ...NOTION,
        databaseId: dashed,
      });
      const body = (await res.json()) as TrackerSavedResponse;

      expect(res.status).toBe(201);
      expect(body.entry.tracker).toEqual(NOTION);
      expect(await readStoredKeys()).toEqual(["notion:ACME"]);
    });

    it.each([
      ["no Connection", undefined],
      ["a failing one", ConnectionStates.FAILING],
      ["a pending one", ConnectionStates.PENDING],
    ])(
      "refuses a Notion or Jira entry with 409 while its type has %s",
      async (_case, state) => {
        if (state !== undefined) {
          await seedTrackerConnection(TrackerConnectionTypes.NOTION, state);
          await seedTrackerConnection(TrackerConnectionTypes.JIRA, state);
        }

        const notion = await addTracker(buildApp(), NOTION);
        const jira = await addTracker(buildApp(), JIRA);

        expect(notion.status).toBe(409);
        expect(await readCode(notion)).toBe(
          ApiErrorCodes.TRACKER_NOT_CONNECTED,
        );
        expect(jira.status).toBe(409);
        expect(await readCode(jira)).toBe(ApiErrorCodes.TRACKER_NOT_CONNECTED);
        expect(await readStoredKeys()).toEqual([]);
      },
    );

    it("asks for the host passphrase, since an entry widens what runs read", async () => {
      const app = buildGuardedApp();

      const refused = await addTracker(app, GITHUB);
      const saved = await addTracker(app, GITHUB, PASSPHRASE);

      expect(refused.status).toBe(403);
      expect(await readCode(refused)).toBe(
        ApiErrorCodes.SETTINGS_PASSPHRASE_REQUIRED,
      );
      expect(saved.status).toBe(201);
    });

    it.each([
      ["a second GitHub entry", GITHUB, { kind: "github" }],
      ["a second Jira entry", JIRA, { kind: "jira", projectKeys: ["WEB"] }],
      [
        "a Jira key on a Notion prefix",
        NOTION,
        { kind: "jira", projectKeys: ["acme"] },
      ],
    ])(
      "refuses %s with 409 tracker-conflict, counting no passphrase try",
      async (_case, stored, next) => {
        await seedTrackerConnection(TrackerConnectionTypes.NOTION);
        await seedTrackerConnection(TrackerConnectionTypes.JIRA);
        await addStored(stored);
        const before = await readStoredKeys();

        const res = await addTracker(buildGuardedApp(), next, "guess");

        expect(res.status).toBe(409);
        expect(await readCode(res)).toBe(ApiErrorCodes.TRACKER_CONFLICT);
        expect(await readStoredKeys()).toEqual(before);
        expect(await readWrongTries()).not.toContain(1);
      },
    );

    it("lets only one of two saves read at one revision land", async () => {
      const readAt = await readRevision();
      const app = buildApp();

      const first = await sendAs(app, {
        method: "POST",
        body: { tracker: GITHUB, readRevision: readAt },
      });
      const second = await sendAs(app, {
        method: "POST",
        body: { tracker: { kind: "github" }, readRevision: readAt },
      });

      expect(first.status).toBe(201);
      expect(second.status).toBe(409);
      expect(await readStoredKeys()).toEqual(["github"]);
    });

    it.each([
      ["a prefix the file refuses", { ...NOTION, keyPrefix: "not a prefix" }],
      ["a board id the file refuses", { ...NOTION, databaseId: "board" }],
      [
        "siblingRepos, which stays in the file",
        { kind: "github", siblingRepos: true },
      ],
      ["a kind the file does not know", { kind: "linear" }],
    ])(
      "refuses %s with 400 tracker-invalid, counting no passphrase try",
      async (_case, tracker) => {
        const res = await addTracker(buildGuardedApp(), tracker, "guess");

        expect(res.status).toBe(400);
        expect(await readCode(res)).toBe(ApiErrorCodes.TRACKER_INVALID);
        expect(await readRevision()).toBe("0");
        expect(await readWrongTries()).not.toContain(1);
      },
    );

    it.each([
      ["a body with no revision", { tracker: GITHUB }],
      ["a body with no tracker", { readRevision: "0" }],
      [
        "a body with a field it does not know",
        { tracker: GITHUB, readRevision: "0", at: 1 },
      ],
    ])("refuses %s with 400 invalid-request", async (_case, body) => {
      const res = await sendAs(buildApp(), { method: "POST", body });

      expect(res.status).toBe(400);
      expect(await readCode(res)).toBe(ApiErrorCodes.INVALID_REQUEST);
    });

    it("refuses an Operator's API token with 403 human-only", async () => {
      const token = await seedApiToken(
        harness.handle,
        kp,
        AccessLevels.EXTERNAL_WRITE,
      );

      const res = await buildApp().request(PATH, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({ tracker: GITHUB, readRevision: "0" }),
      });

      expect(res.status).toBe(403);
      expect(await readCode(res)).toBe(ApiErrorCodes.HUMAN_ONLY);
    });
  });

  describe("the audit row", () => {
    it("names the added entry's id and key", async () => {
      const id = await addStored(GITHUB);

      expect(await readAuditRows()).toEqual([
        {
          outcome: "ok",
          target_type: "instance_setting_entry",
          target_id: id,
          setting: LIST_KEY,
          entry_key: "github",
        },
      ]);
    });

    it("names the changed entry's id and key", async () => {
      await seedTrackerConnection(TrackerConnectionTypes.JIRA);
      const id = await addStored(JIRA);

      await changeTracker(buildApp(), id, { ...JIRA, projectKeys: ["DEV"] });

      expect((await readAuditRows())[1]).toEqual({
        outcome: "ok",
        target_type: "instance_setting_entry",
        target_id: id,
        setting: LIST_KEY,
        entry_key: "jira",
      });
    });

    it("leaves out a Notion key the ledger refuses, keeping the id", async () => {
      await seedTrackerConnection(TrackerConnectionTypes.NOTION);
      const id = await addStored(NOTION);

      await changeTracker(buildApp(), id, {
        ...NOTION,
        databaseId: "d".repeat(32),
      });

      expect((await readAuditRows())[1]).toEqual({
        outcome: "ok",
        target_type: "instance_setting_entry",
        target_id: id,
        setting: LIST_KEY,
        entry_key: null,
      });
    });

    it("names a refused change's entry id and key", async () => {
      const id = await addStored(GITHUB);

      await changeTracker(buildGuardedApp(), id, { kind: "github" });

      expect((await readAuditRows())[1]).toMatchObject({
        outcome: "denied",
        target_type: "instance_setting_entry",
        target_id: id,
        entry_key: "github",
      });
    });

    it("names the removed entry's id and key", async () => {
      const id = await addStored(GITHUB);

      await removeTracker(buildApp(), id);

      expect((await readAuditRows())[1]).toEqual({
        outcome: "ok",
        target_type: "instance_setting_entry",
        target_id: id,
        setting: LIST_KEY,
        entry_key: "github",
      });
    });
  });

  describe("changing", () => {
    it("asks for the host passphrase, since a change widens what runs read", async () => {
      const id = await addStored(GITHUB);
      const app = buildGuardedApp();

      const refused = await changeTracker(app, id, { kind: "github" });
      const saved = await changeTracker(
        app,
        id,
        { kind: "github" },
        PASSPHRASE,
      );

      expect(refused.status).toBe(403);
      expect(await readCode(refused)).toBe(
        ApiErrorCodes.SETTINGS_PASSPHRASE_REQUIRED,
      );
      expect(saved.status).toBe(200);
    });

    it("replaces the entry and answers it under a new id", async () => {
      const oldId = await addStored(GITHUB);

      const res = await changeTracker(buildApp(), oldId, { kind: "github" });
      const body = (await res.json()) as TrackerSavedResponse;

      expect(res.status).toBe(200);
      expect(body.entry.tracker).toEqual({ kind: "github" });
      expect(body.entry.id).not.toBe(oldId);
      expect(body.revision).toBe(await readRevision());
      const view = await sendAs(buildApp(), { method: "GET" });
      expect(((await view.json()) as TrackersView).entries).toEqual([
        body.entry,
      ]);
    });

    it("keeps a Notion prefix the entry already holds", async () => {
      await seedTrackerConnection(TrackerConnectionTypes.NOTION);
      const id = await addStored(NOTION);

      const res = await changeTracker(buildApp(), id, {
        ...NOTION,
        databaseId: "d".repeat(32),
      });

      expect(res.status).toBe(200);
      expect(await readStoredKeys()).toEqual(["notion:ACME"]);
    });

    it("refuses a change onto another entry's prefix with 409 tracker-conflict", async () => {
      await seedTrackerConnection(TrackerConnectionTypes.NOTION);
      await seedTrackerConnection(TrackerConnectionTypes.JIRA);
      await addStored(NOTION);
      const jiraId = await addStored(JIRA);

      const res = await changeTracker(buildApp(), jiraId, {
        kind: "jira",
        projectKeys: ["ACME"],
      });

      expect(res.status).toBe(409);
      expect(await readCode(res)).toBe(ApiErrorCodes.TRACKER_CONFLICT);
    });

    it("refuses a change to a Notion entry once its Connection is gone", async () => {
      await seedTrackerConnection(TrackerConnectionTypes.NOTION);
      const id = await addStored(NOTION);
      await createConnectionStore(harness.handle).remove(
        TrackerConnectionTypes.NOTION,
      );

      const res = await changeTracker(buildApp(), id, {
        ...NOTION,
        keyPrefix: "OTHER",
      });

      expect(res.status).toBe(409);
      expect(await readCode(res)).toBe(ApiErrorCodes.TRACKER_NOT_CONNECTED);
      expect(await readStoredKeys()).toEqual(["notion:ACME"]);
    });

    it("answers 404 for an entry no list holds", async () => {
      const res = await changeTracker(buildApp(), "999", GITHUB);

      expect(res.status).toBe(404);
    });
  });

  describe("removing", () => {
    it("removes the entry without the host passphrase", async () => {
      const id = await addStored(GITHUB);
      const app = buildGuardedApp();

      const res = await removeTracker(app, id);

      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({ revision: await readRevision() });
      expect(await readStoredKeys()).toEqual([]);
    });

    it("refuses a removal read before the list's last change", async () => {
      await seedTrackerConnection(TrackerConnectionTypes.JIRA);
      const id = await addStored(GITHUB);
      await addStored(JIRA);

      const res = await removeTracker(buildApp(), id, "0");

      expect(res.status).toBe(409);
      expect(await readCode(res)).toBe(
        ApiErrorCodes.SETTING_CHANGED_SINCE_READ,
      );
    });

    it("answers 404 for an entry no list holds and 400 with no revision", async () => {
      const unknown = await removeTracker(buildApp(), "999");
      const noRevision = await sendAs(buildApp(), {
        method: "DELETE",
        path: `${PATH}/1`,
      });

      expect(unknown.status).toBe(404);
      expect(noRevision.status).toBe(400);
    });
  });
});
