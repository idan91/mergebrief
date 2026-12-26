// The daily cap and the draft wait over PGlite: who may save them, what
// each save checks, when a save needs the host passphrase, and what the
// audit row keeps of the change.
import {
  ApiErrorCodes,
  SETTINGS_PASSPHRASE_HEADER,
  encodeSettingsPassphrase,
  type DailyCapSavedResponse,
  type DraftDebounceSavedResponse,
  type InstanceConfigView,
} from "contract";
import { makeFakeGitHub } from "github/testing";
import {
  createInstanceSettingsReader,
  createInstanceSettingsStore,
  type KeyProvider,
} from "persistence";
import {
  setTestDailyCap,
  setTestDraftDebounce,
  setTestSettingValue,
} from "persistence/testing";
import { AccessLevels, InstanceConfigKeys, DailyCaps } from "types";
import { beforeEach, describe, expect, it } from "vitest";
import { createApp, type ApiApp, type AppDeps } from "../src/index";
import { createSettingsPassphrase } from "../src/instance-settings/settings-passphrase";
import { createSettingsSettingValues } from "../src/instance-settings/setting-values";
import { testLogger } from "./logging";
import {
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

const ROOT = "/api/instance-settings";
const DAILY_CAP_PATH = `${ROOT}/daily-cap`;
const DRAFT_DEBOUNCE_PATH = `${ROOT}/draft-debounce`;
const OPERATOR_IDS: ReadonlySet<bigint> = new Set([BigInt(REVIEWER_ID)]);
const SIXTEEN_MINUTES_MS = 16 * 60_000;
const PASSPHRASE = "correct horse battery";
const NOT_AN_OPERATOR = { id: 4100n, login: "cara" };

interface Save {
  readonly cookie: string;
  readonly body: unknown;
  /** The host passphrase the request carries, encoded as the page sends it. */
  readonly passphrase?: string;
}

describe("the daily cap and the draft wait", () => {
  const harness = registerSharedPglite();
  let kp: KeyProvider;

  beforeEach(() => {
    kp = createKeyProvider();
  });

  function buildApp(overrides: Partial<AppDeps> = {}): ApiApp {
    const fake = makeFakeGitHub();
    const reader = createInstanceSettingsReader(
      createInstanceSettingsStore(harness.handle),
    );
    return createApp({
      logger: testLogger(),
      handle: harness.handle,
      webhookSecret: SECRET,
      auth: buildFakeAuthDeps(kp, fake),
      operatorIds: OPERATOR_IDS,
      settingValues: createSettingsSettingValues(reader, testLogger()),
      ...buildFakeInstallationDeps(fake),
      ...overrides,
    });
  }

  function buildGuardedApp(): ApiApp {
    return buildApp({
      settingsPassphrase: createSettingsPassphrase(PASSPHRASE),
    });
  }

  async function signInOperator(): Promise<string> {
    const { cookie } = await seedSignIn(harness.handle, kp);
    return cookie;
  }

  function save(app: ApiApp, path: string, options: Save) {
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
    return app.request(path, {
      method: "PUT",
      headers,
      body: JSON.stringify(options.body),
    });
  }

  async function readRevision(): Promise<string> {
    const revision = await createInstanceSettingsStore(
      harness.handle,
    ).readRevision();
    return String(revision);
  }

  async function readStored(key: string): Promise<unknown> {
    const reading = await createInstanceSettingsStore(harness.handle).read();
    return reading.settings.get(key);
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
      `select operation, outcome, target_type, metadata->>'setting' as setting,
              metadata->'old_value' as old_value,
              metadata->'new_value' as new_value,
              metadata->>'reason' as reason
         from audit_log
        where operation like 'set-%'
        order by id`,
    );
  }

  describe("who may save", () => {
    it("refuses an Operator's API token with 403 human-only", async () => {
      const token = await seedApiToken(
        harness.handle,
        kp,
        AccessLevels.EXTERNAL_WRITE,
      );

      const res = await buildApp().request(DAILY_CAP_PATH, {
        method: "PUT",
        headers: {
          Authorization: `Bearer ${token}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({ value: 10, readRevision: "0" }),
      });

      expect(res.status).toBe(403);
      expect(await readCode(res)).toBe(ApiErrorCodes.HUMAN_ONLY);
      expect(await readStored(InstanceConfigKeys.DAILY_CAP)).toBeUndefined();
    });

    it("refuses a signed-in person who is no Operator", async () => {
      const { cookie } = await seedSignIn(harness.handle, kp, {
        reviewer: {
          id: brandReviewerId(NOT_AN_OPERATOR.id),
          login: NOT_AN_OPERATOR.login,
        },
      });
      const app = buildApp();

      const cap = await save(app, DAILY_CAP_PATH, {
        cookie,
        body: { value: 10, readRevision: "0" },
      });
      const wait = await save(app, DRAFT_DEBOUNCE_PATH, {
        cookie,
        body: { value: 60, readRevision: "0" },
      });

      expect(cap.status).toBe(403);
      expect(await readCode(cap)).toBe(ApiErrorCodes.OPERATOR_ONLY);
      expect(wait.status).toBe(403);
      expect(await readCode(wait)).toBe(ApiErrorCodes.OPERATOR_ONLY);
    });

    it("refuses a save on a sign-in older than 15 minutes", async () => {
      const cookie = await signInOperator();
      const later = buildApp({
        now: () => new Date(Date.now() + SIXTEEN_MINUTES_MS),
      });

      const cap = await save(later, DAILY_CAP_PATH, {
        cookie,
        body: { value: 10, readRevision: "0" },
      });
      const wait = await save(later, DRAFT_DEBOUNCE_PATH, {
        cookie,
        body: { value: 60, readRevision: "0" },
      });

      expect(cap.status).toBe(403);
      expect(await readCode(cap)).toBe(ApiErrorCodes.SIGN_IN_TOO_OLD);
      expect(wait.status).toBe(403);
      expect(await readCode(wait)).toBe(ApiErrorCodes.SIGN_IN_TOO_OLD);
      expect(await readRevision()).toBe("0");
    });
  });

  describe("Combined policy", () => {
    const path = `${ROOT}/combined-policy`;
    const caps = { runs: 3, tokens: 10000, micros: 1000 };
    const value = {
      display: true,
      initial: true,
      updates: false,
      route: { provider: "openai", model: "gpt-6.3-astra", effort: "medium" },
      limits: {
        inputTokens: 6000,
        outputTokens: 4000,
        totalTokens: 10000,
        timeoutMs: 15000,
      },
      answerTokens: 2000,
      reasoningTokens: 2000,
      allowUnpricedSubscription: false,
      daily: {
        instance: caps,
        repository: caps,
        caller: caps,
        pullRequest: caps,
        provider: caps,
      },
      repositories: [{ repoId: "123" }],
    };
    it("reads a disabled setting and rejects malformed routes without writing", async () => {
      const app = buildApp();
      const cookie = await signInOperator();
      const res = await app.request(path, {
        headers: { Cookie: `__Host-mergebrief_session=${cookie}` },
      });
      expect(res.headers.get("cache-control")).toBe("no-store");
      expect(await res.json()).toEqual({ revision: "0", value: null });
      const refused = await save(app, path, {
        cookie,
        body: { value: { ...value, apiKey: "forbidden" }, readRevision: "0" },
      });
      expect(refused.status).toBe(400);
      expect(await readRevision()).toBe("0");
    });
    it("refuses a stale inherited model and keeps explicit routes", async () => {
      const app = buildApp();
      const cookie = await signInOperator();
      const stale = await save(app, path, {
        cookie,
        body: { value: { ...value, useGenerator: true }, readRevision: "0" },
      });
      expect(stale.status).toBe(400);
      expect(await readRevision()).toBe("0");
      const route = {
        provider: "anthropic",
        model: "claude-opus-5-5",
        effort: "medium",
      };
      const next = { ...value, useGenerator: true, route };
      const response = await save(app, path, {
        cookie,
        body: { value: next, readRevision: "0" },
      });
      expect(response.status).toBe(200);
      expect(await readStored("combined-policy")).toEqual(next);
    });
    it("rejects a stale inherited selection when only the generator changed", async () => {
      const app = buildApp();
      const cookie = await signInOperator();
      const route = {
        provider: "anthropic",
        model: "claude-opus-5-5",
        effort: "medium",
      };
      await setTestSettingValue(harness.handle, "generator", {
        ...route,
        model: "other",
      });
      const stale = await save(app, path, {
        cookie,
        body: {
          value: { ...value, route, useGenerator: true },
          readRevision: "0",
        },
      });
      expect(stale.status).toBe(409);
      expect(await readCode(stale)).toBe(
        ApiErrorCodes.SETTING_CHANGED_SINCE_READ,
      );
      expect(await readStored("combined-policy")).toBeUndefined();
    });
    it("protects all repositories and the removal of an exclusion", async () => {
      const app = buildGuardedApp();
      const cookie = await signInOperator();
      const first = await save(app, path, {
        cookie,
        body: { value, readRevision: "0" },
        passphrase: PASSPHRASE,
      });
      expect(first.status).toBe(200);
      const all = {
        ...value,
        allRepositories: true,
        repositories: [{ repoId: "123", display: false }],
      };
      const body = { value: all, readRevision: "1" };
      const refused = await save(app, path, { cookie, body });
      expect(await readCode(refused)).toBe(
        ApiErrorCodes.SETTINGS_PASSPHRASE_REQUIRED,
      );
      const saved = await save(app, path, {
        cookie,
        body,
        passphrase: PASSPHRASE,
      });
      expect(saved.status).toBe(200);
      const removal = await save(app, path, {
        cookie,
        body: { value: { ...all, repositories: [] }, readRevision: "2" },
      });
      expect(await readCode(removal)).toBe(
        ApiErrorCodes.SETTINGS_PASSPHRASE_REQUIRED,
      );
      expect(await readStored("combined-policy")).toEqual(all);
    });
    it("guards a new recipient even if every budget stays the same", async () => {
      const app = buildGuardedApp();
      const cookie = await signInOperator();
      const original = await save(app, path, {
        cookie,
        body: { value, readRevision: "0" },
        passphrase: PASSPHRASE,
      });
      expect(original.status).toBe(200);
      const route = {
        ...value.route,
        provider: "anthropic",
        model: "claude-opus-5-5",
      };
      const body = { value: { ...value, route }, readRevision: "1" };
      const refused = await save(app, path, { cookie, body });
      expect(await readCode(refused)).toBe(
        ApiErrorCodes.SETTINGS_PASSPHRASE_REQUIRED,
      );
      expect(await readStored("combined-policy")).toEqual(value);
    });
    it("guards enabling, permits disabling and rejects stale changes", async () => {
      const app = buildGuardedApp();
      const cookie = await signInOperator();
      const body = { value, readRevision: "0" };
      const refused = await save(app, path, { cookie, body });
      expect(await readCode(refused)).toBe(
        ApiErrorCodes.SETTINGS_PASSPHRASE_REQUIRED,
      );
      const enabled = await save(app, path, {
        cookie,
        body,
        passphrase: PASSPHRASE,
      });
      expect(enabled.status).toBe(200);
      expect(await enabled.json()).toEqual({ revision: "1", value });
      const res = await app.request(path, {
        headers: { Cookie: `__Host-mergebrief_session=${cookie}` },
      });
      expect(await res.json()).toEqual({ revision: "1", value });
      const disabled = { ...value, initial: false };
      const stale = await save(app, path, {
        cookie,
        body: { value: disabled, readRevision: "0" },
      });
      expect(stale.status).toBe(409);
      const off = await save(app, path, {
        cookie,
        body: { value: disabled, readRevision: "1" },
      });
      expect(off.status).toBe(200);
      expect(await readStored("combined-policy")).toEqual(disabled);
      const audit = await readAuditRows();
      expect(JSON.stringify(audit)).not.toContain("repositories");
    });
    it("lets an Operator reduce limits while loosening saves are locked", async () => {
      const app = buildGuardedApp();
      const cookie = await signInOperator();
      const original = await save(app, path, {
        cookie,
        body: { value, readRevision: "0" },
        passphrase: PASSPHRASE,
      });
      expect(original.status).toBe(200);
      const reduced = {
        ...value,
        limits: { ...value.limits, totalTokens: 5000 },
      };
      const lower = await save(app, path, {
        cookie,
        body: { value: reduced, readRevision: "1" },
      });
      expect(lower.status).toBe(200);
      const raise = await save(app, path, {
        cookie,
        body: { value, readRevision: "2" },
      });
      expect(await readCode(raise)).toBe(
        ApiErrorCodes.SETTINGS_PASSPHRASE_REQUIRED,
      );
    });
    it("denies both reading and saving to non-Operators", async () => {
      const app = buildApp({ operatorIds: new Set() });
      const cookie = await signInOperator();
      const read = await app.request(path, {
        headers: { Cookie: `__Host-mergebrief_session=${cookie}` },
      });
      expect(read.status).toBe(403);
      const write = await save(app, path, {
        cookie,
        body: { value, readRevision: "0" },
      });
      expect(write.status).toBe(403);
    });
  });

  describe("saving the daily cap", () => {
    it("stores a cap and answers the new revision and value", async () => {
      const app = buildApp();
      const cookie = await signInOperator();

      const res = await save(app, DAILY_CAP_PATH, {
        cookie,
        body: { value: 25, readRevision: "0" },
      });

      expect(res.status).toBe(200);
      expect(res.headers.get("cache-control")).toBe("no-store");
      const body = (await res.json()) as DailyCapSavedResponse;
      expect(body).toEqual({ revision: await readRevision(), value: 25 });
      expect(await readStored(InstanceConfigKeys.DAILY_CAP)).toBe(25);
    });

    it("stores unlimited", async () => {
      const app = buildApp();
      const cookie = await signInOperator();

      const res = await save(app, DAILY_CAP_PATH, {
        cookie,
        body: { value: DailyCaps.UNLIMITED, readRevision: "0" },
      });

      expect(res.status).toBe(200);
      const body = (await res.json()) as DailyCapSavedResponse;
      expect(body.value).toBe(DailyCaps.UNLIMITED);
      expect(await readStored(InstanceConfigKeys.DAILY_CAP)).toBe(
        DailyCaps.UNLIMITED,
      );
    });

    it("answers the saved cap on the spend read, no restart", async () => {
      const app = buildApp();
      const cookie = await signInOperator();

      await save(app, DAILY_CAP_PATH, {
        cookie,
        body: { value: 7, readRevision: "0" },
      });
      const spend = await app.request("/api/spend", {
        headers: { Cookie: `__Host-mergebrief_session=${cookie}` },
      });

      expect(spend.status).toBe(200);
      const view: unknown = await spend.json();
      expect(view).toMatchObject({ cap: 7 });
    });

    it.each([
      { label: "zero", value: 0 },
      { label: "a negative number", value: -3 },
      { label: "a fraction", value: 2.5 },
      { label: "another word", value: "none" },
      { label: "null", value: null },
    ])("answers 400 daily-cap-invalid for $label", async ({ value }) => {
      const app = buildApp();
      const cookie = await signInOperator();

      const res = await save(app, DAILY_CAP_PATH, {
        cookie,
        body: { value, readRevision: "0" },
      });

      expect(res.status).toBe(400);
      expect(await readCode(res)).toBe(ApiErrorCodes.DAILY_CAP_INVALID);
      expect(await readStored(InstanceConfigKeys.DAILY_CAP)).toBeUndefined();
    });

    it.each([
      { label: "no revision", body: { value: 10 } },
      { label: "no value", body: { readRevision: "0" } },
      {
        label: "a field it does not know",
        body: { value: 10, readRevision: "0", x: 1 },
      },
      {
        label: "a revision that is no number",
        body: { value: 10, readRevision: "r1" },
      },
    ])(
      "answers 400 invalid-request for a body with $label",
      async ({ body }) => {
        const app = buildApp();
        const cookie = await signInOperator();

        const res = await save(app, DAILY_CAP_PATH, { cookie, body });

        expect(res.status).toBe(400);
        expect(await readCode(res)).toBe(ApiErrorCodes.INVALID_REQUEST);
      },
    );

    it("saves on the revision the config read answers, then on the save's own", async () => {
      const app = buildApp();
      const cookie = await signInOperator();
      await setTestDailyCap(harness.handle, 50);
      const read = await app.request("/api/instance-config", {
        headers: { Cookie: `__Host-mergebrief_session=${cookie}` },
      });
      const view = (await read.json()) as InstanceConfigView;

      const first = await save(app, DAILY_CAP_PATH, {
        cookie,
        body: { value: 40, readRevision: view.revision },
      });
      const saved = (await first.json()) as DailyCapSavedResponse;
      const second = await save(app, DAILY_CAP_PATH, {
        cookie,
        body: { value: 30, readRevision: saved.revision },
      });

      expect(view.revision).not.toBe("0");
      expect(first.status).toBe(200);
      expect(second.status).toBe(200);
      expect(await readStored(InstanceConfigKeys.DAILY_CAP)).toBe(30);
    });

    it("answers 409 when the cap changed after the Operator read it", async () => {
      const app = buildApp();
      const cookie = await signInOperator();
      const pageRead = await readRevision();
      await setTestDailyCap(harness.handle, 50);

      const res = await save(app, DAILY_CAP_PATH, {
        cookie,
        body: { value: 40, readRevision: pageRead },
      });

      expect(res.status).toBe(409);
      expect(await readCode(res)).toBe(
        ApiErrorCodes.SETTING_CHANGED_SINCE_READ,
      );
      expect(await readStored(InstanceConfigKeys.DAILY_CAP)).toBe(50);
    });

    it("saves over a change to the draft wait since the Operator read", async () => {
      const app = buildApp();
      const cookie = await signInOperator();
      const pageRead = await readRevision();
      await setTestDraftDebounce(harness.handle, 30);

      const res = await save(app, DAILY_CAP_PATH, {
        cookie,
        body: { value: 40, readRevision: pageRead },
      });

      expect(res.status).toBe(200);
      expect(await readStored(InstanceConfigKeys.DAILY_CAP)).toBe(40);
    });

    it("records the old and new cap on the audit row", async () => {
      const app = buildApp();
      const cookie = await signInOperator();
      await setTestDailyCap(harness.handle, 300);

      await save(app, DAILY_CAP_PATH, {
        cookie,
        body: { value: 120, readRevision: await readRevision() },
      });
      await save(app, DAILY_CAP_PATH, {
        cookie,
        body: {
          value: DailyCaps.UNLIMITED,
          readRevision: await readRevision(),
        },
      });

      expect(await readAuditRows()).toEqual([
        {
          operation: "set-daily-cap",
          outcome: "ok",
          target_type: "instance_setting",
          setting: InstanceConfigKeys.DAILY_CAP,
          old_value: 300,
          new_value: 120,
          reason: null,
        },
        {
          operation: "set-daily-cap",
          outcome: "ok",
          target_type: "instance_setting",
          setting: InstanceConfigKeys.DAILY_CAP,
          old_value: 120,
          new_value: DailyCaps.UNLIMITED,
          reason: null,
        },
      ]);
    });

    it("records the default as the old cap when none was saved", async () => {
      const app = buildApp();
      const cookie = await signInOperator();

      await save(app, DAILY_CAP_PATH, {
        cookie,
        body: { value: 10, readRevision: "0" },
      });

      const [row] = await readAuditRows();
      expect(row).toMatchObject({ old_value: 300, new_value: 10 });
    });

    it("saves an unchanged cap with no passphrase", async () => {
      const app = buildGuardedApp();
      const cookie = await signInOperator();
      await setTestDailyCap(harness.handle, 80);
      const before = await readRevision();

      const res = await save(app, DAILY_CAP_PATH, {
        cookie,
        body: { value: 80, readRevision: before },
      });

      expect(res.status).toBe(200);
      const body = (await res.json()) as DailyCapSavedResponse;
      expect(body.value).toBe(80);
      const [row] = await readAuditRows();
      expect(row).toMatchObject({ old_value: 80, new_value: 80 });
    });
  });

  describe("the daily cap on an instance with a host passphrase", () => {
    it("asks a raise for the passphrase and stores nothing", async () => {
      const app = buildGuardedApp();
      const cookie = await signInOperator();
      await setTestDailyCap(harness.handle, 100);

      const res = await save(app, DAILY_CAP_PATH, {
        cookie,
        body: { value: 101, readRevision: await readRevision() },
      });

      expect(res.status).toBe(403);
      expect(await readCode(res)).toBe(
        ApiErrorCodes.SETTINGS_PASSPHRASE_REQUIRED,
      );
      expect(await readStored(InstanceConfigKeys.DAILY_CAP)).toBe(100);
    });

    it("asks unlimited for the passphrase", async () => {
      const app = buildGuardedApp();
      const cookie = await signInOperator();

      const res = await save(app, DAILY_CAP_PATH, {
        cookie,
        body: { value: DailyCaps.UNLIMITED, readRevision: "0" },
      });

      expect(res.status).toBe(403);
      expect(await readCode(res)).toBe(
        ApiErrorCodes.SETTINGS_PASSPHRASE_REQUIRED,
      );
    });

    it("raises the cap when the save carries the passphrase", async () => {
      const app = buildGuardedApp();
      const cookie = await signInOperator();

      const res = await save(app, DAILY_CAP_PATH, {
        cookie,
        body: { value: 500, readRevision: "0" },
        passphrase: PASSPHRASE,
      });

      expect(res.status).toBe(200);
      expect(await readStored(InstanceConfigKeys.DAILY_CAP)).toBe(500);
    });

    it("lowers the cap with no passphrase", async () => {
      const app = buildGuardedApp();
      const cookie = await signInOperator();

      const res = await save(app, DAILY_CAP_PATH, {
        cookie,
        body: { value: 299, readRevision: "0" },
      });

      expect(res.status).toBe(200);
      expect(await readStored(InstanceConfigKeys.DAILY_CAP)).toBe(299);
    });

    it("lowers an unlimited cap with no passphrase", async () => {
      const app = buildGuardedApp();
      const cookie = await signInOperator();
      await setTestDailyCap(harness.handle, DailyCaps.UNLIMITED);

      const res = await save(app, DAILY_CAP_PATH, {
        cookie,
        body: { value: 100_000, readRevision: await readRevision() },
      });

      expect(res.status).toBe(200);
    });

    it("records a denied raise with its reason and both caps", async () => {
      const app = buildGuardedApp();
      const cookie = await signInOperator();

      await save(app, DAILY_CAP_PATH, {
        cookie,
        body: { value: 400, readRevision: "0" },
        passphrase: "guess",
      });

      expect(await readAuditRows()).toEqual([
        {
          operation: "set-daily-cap",
          outcome: "denied",
          target_type: "instance_setting",
          setting: InstanceConfigKeys.DAILY_CAP,
          old_value: 300,
          new_value: 400,
          reason: ApiErrorCodes.SETTINGS_PASSPHRASE_WRONG,
        },
      ]);
    });

    it("judges a raise against the cap now, not a revision from later", async () => {
      const app = buildGuardedApp();
      const cookie = await signInOperator();
      await setTestDailyCap(harness.handle, 100);

      const res = await save(app, DAILY_CAP_PATH, {
        cookie,
        body: { value: 200, readRevision: "999999" },
      });

      expect(res.status).toBe(403);
      expect(await readCode(res)).toBe(
        ApiErrorCodes.SETTINGS_PASSPHRASE_REQUIRED,
      );
    });
  });

  describe("saving the draft wait", () => {
    it("stores a wait and answers the new revision and value", async () => {
      const app = buildApp();
      const cookie = await signInOperator();

      const res = await save(app, DRAFT_DEBOUNCE_PATH, {
        cookie,
        body: { value: 90.5, readRevision: "0" },
      });

      expect(res.status).toBe(200);
      const body = (await res.json()) as DraftDebounceSavedResponse;
      expect(body).toEqual({ revision: await readRevision(), value: 90.5 });
      expect(await readStored(InstanceConfigKeys.DRAFT_DEBOUNCE)).toBe(90.5);
    });

    it("turns the wait off with null", async () => {
      const app = buildApp();
      const cookie = await signInOperator();
      await setTestDraftDebounce(harness.handle, 60);

      const res = await save(app, DRAFT_DEBOUNCE_PATH, {
        cookie,
        body: { value: null, readRevision: await readRevision() },
      });

      expect(res.status).toBe(200);
      const body = (await res.json()) as DraftDebounceSavedResponse;
      expect(body.value).toBeNull();
      expect(await readStored(InstanceConfigKeys.DRAFT_DEBOUNCE)).toBeNull();
    });

    it.each([
      { label: "zero", value: 0 },
      { label: "a negative number", value: -1 },
      { label: "a string", value: "60" },
      { label: "unlimited", value: DailyCaps.UNLIMITED },
    ])("answers 400 draft-debounce-invalid for $label", async ({ value }) => {
      const app = buildApp();
      const cookie = await signInOperator();

      const res = await save(app, DRAFT_DEBOUNCE_PATH, {
        cookie,
        body: { value, readRevision: "0" },
      });

      expect(res.status).toBe(400);
      expect(await readCode(res)).toBe(ApiErrorCodes.DRAFT_DEBOUNCE_INVALID);
    });

    it("answers 409 when the wait changed after the Operator read it", async () => {
      const app = buildApp();
      const cookie = await signInOperator();
      await setTestDraftDebounce(harness.handle, 60);

      const res = await save(app, DRAFT_DEBOUNCE_PATH, {
        cookie,
        body: { value: 30, readRevision: "0" },
      });

      expect(res.status).toBe(409);
      expect(await readCode(res)).toBe(
        ApiErrorCodes.SETTING_CHANGED_SINCE_READ,
      );
    });

    it("never asks for the passphrase, on or off", async () => {
      const app = buildGuardedApp();
      const cookie = await signInOperator();

      const on = await save(app, DRAFT_DEBOUNCE_PATH, {
        cookie,
        body: { value: 600, readRevision: "0" },
      });
      const off = await save(app, DRAFT_DEBOUNCE_PATH, {
        cookie,
        body: { value: null, readRevision: await readRevision() },
      });

      expect(on.status).toBe(200);
      expect(off.status).toBe(200);
    });

    it("records the old and new wait, off as a token", async () => {
      const app = buildApp();
      const cookie = await signInOperator();

      await save(app, DRAFT_DEBOUNCE_PATH, {
        cookie,
        body: { value: 45, readRevision: "0" },
      });

      expect(await readAuditRows()).toEqual([
        {
          operation: "set-draft-debounce",
          outcome: "ok",
          target_type: "instance_setting",
          setting: InstanceConfigKeys.DRAFT_DEBOUNCE,
          old_value: "off",
          new_value: 45,
          reason: null,
        },
      ]);
    });
  });
});
