// The instance's trigger conditions over PGlite: who may read and save them,
// the check a save runs, and what the audit row keeps of the change.
import { ApiErrorCodes, type TriggerConditionsView } from "contract";
import { makeFakeGitHub } from "github/testing";
import {
  createInstanceSettingsReader,
  createInstanceSettingsStore,
  type KeyProvider,
} from "persistence";
import { setTestSettingValue } from "persistence/testing";
import { AccessLevels } from "types";
import { InstanceConfigKeys } from "types/instance-config";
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

const PATH = "/api/instance-settings/trigger-conditions";
const KEY = InstanceConfigKeys.TRIGGER_CONDITIONS;
const OPERATOR_IDS: ReadonlySet<bigint> = new Set([BigInt(REVIEWER_ID)]);
const SIXTEEN_MINUTES_MS = 16 * 60_000;
const NOT_AN_OPERATOR = { id: 4100n, login: "cara" };

const READY_AND_LABELLED = {
  readyForReview: "on",
  labels: ["ready"],
  any: { bots: { coderabbit: "approved" }, ci: "required" },
};

describe("the instance's trigger conditions", () => {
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

  async function signInOperator(): Promise<string> {
    const { cookie } = await seedSignIn(harness.handle, kp);
    return cookie;
  }

  function cookieHeaders(cookie: string): Record<string, string> {
    return {
      ...SAME_ORIGIN_HEADERS,
      Cookie: `__Host-mergebrief_session=${cookie}`,
      "content-type": "application/json",
    };
  }

  function save(app: ApiApp, cookie: string, body: unknown) {
    return app.request(PATH, {
      method: "PUT",
      headers: cookieHeaders(cookie),
      body: JSON.stringify(body),
    });
  }

  function read(app: ApiApp, cookie: string) {
    return app.request(PATH, { headers: cookieHeaders(cookie) });
  }

  async function readRevision(): Promise<string> {
    const revision = await createInstanceSettingsStore(
      harness.handle,
    ).readRevision();
    return String(revision);
  }

  async function readStored(): Promise<unknown> {
    const reading = await createInstanceSettingsStore(harness.handle).read();
    return reading.settings.get(KEY);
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
      `select operation, outcome, metadata->>'setting' as setting,
              metadata->'old_value' as old_value,
              metadata->'new_value' as new_value
         from audit_log
        where operation = 'set-trigger-conditions'
        order by id`,
    );
  }

  describe("who may read and save", () => {
    it("refuses an Operator's API token with 403 human-only", async () => {
      const token = await seedApiToken(
        harness.handle,
        kp,
        AccessLevels.EXTERNAL_WRITE,
      );

      const res = await buildApp().request(PATH, {
        method: "PUT",
        headers: {
          Authorization: `Bearer ${token}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({ value: "off", readRevision: "0" }),
      });

      expect(res.status).toBe(403);
      expect(await readCode(res)).toBe(ApiErrorCodes.HUMAN_ONLY);
      expect(await readStored()).toBeUndefined();
    });

    it("refuses a signed-in person who is no Operator", async () => {
      const { cookie } = await seedSignIn(harness.handle, kp, {
        reviewer: {
          id: brandReviewerId(NOT_AN_OPERATOR.id),
          login: NOT_AN_OPERATOR.login,
        },
      });
      const app = buildApp();

      const reading = await read(app, cookie);
      const saving = await save(app, cookie, {
        value: "off",
        readRevision: "0",
      });

      expect(reading.status).toBe(403);
      expect(await readCode(reading)).toBe(ApiErrorCodes.OPERATOR_ONLY);
      expect(saving.status).toBe(403);
      expect(await readCode(saving)).toBe(ApiErrorCodes.OPERATOR_ONLY);
    });

    it("refuses a save on a sign-in older than 15 minutes", async () => {
      const cookie = await signInOperator();
      const later = buildApp({
        now: () => new Date(Date.now() + SIXTEEN_MINUTES_MS),
      });

      const res = await save(later, cookie, {
        value: READY_AND_LABELLED,
        readRevision: "0",
      });

      expect(res.status).toBe(403);
      expect(await readCode(res)).toBe(ApiErrorCodes.SIGN_IN_TOO_OLD);
      expect(await readRevision()).toBe("0");
    });
  });

  describe("reading", () => {
    it("answers no block and the revision when none is stored", async () => {
      const res = await read(buildApp(), await signInOperator());

      expect(res.status).toBe(200);
      expect(res.headers.get("cache-control")).toBe("no-store");
      expect((await res.json()) as TriggerConditionsView).toEqual({
        revision: "0",
        value: null,
        unreadable: false,
      });
    });

    it("answers the stored block in the file's shape", async () => {
      await setTestSettingValue(harness.handle, KEY, READY_AND_LABELLED);

      const res = await read(buildApp(), await signInOperator());

      expect((await res.json()) as TriggerConditionsView).toEqual({
        revision: await readRevision(),
        value: READY_AND_LABELLED,
        unreadable: false,
      });
    });

    it("answers a stored block that does not parse as unreadable, not none", async () => {
      await setTestSettingValue(harness.handle, KEY, { paths: ["src/**"] });

      const res = await read(buildApp(), await signInOperator());

      expect(res.status).toBe(200);
      expect((await res.json()) as TriggerConditionsView).toEqual({
        revision: await readRevision(),
        value: null,
        unreadable: true,
      });
    });
  });

  describe("saving", () => {
    it("stores the block in the file's shape and answers it", async () => {
      const res = await save(buildApp(), await signInOperator(), {
        value: { ...READY_AND_LABELLED, readyForReview: true },
        readRevision: "0",
      });

      expect(res.status).toBe(200);
      expect(res.headers.get("cache-control")).toBe("no-store");
      expect((await res.json()) as TriggerConditionsView).toEqual({
        revision: await readRevision(),
        value: READY_AND_LABELLED,
        unreadable: false,
      });
      expect(await readStored()).toEqual(READY_AND_LABELLED);
    });

    it("saves a good block over one that does not parse", async () => {
      await setTestSettingValue(harness.handle, KEY, { paths: ["src/**"] });
      const app = buildApp();
      const cookie = await signInOperator();
      const page = (await (
        await read(app, cookie)
      ).json()) as TriggerConditionsView;

      const res = await save(app, cookie, {
        value: READY_AND_LABELLED,
        readRevision: page.revision,
      });

      expect(res.status).toBe(200);
      expect(await readStored()).toEqual(READY_AND_LABELLED);
      const rows = await readAuditRows();
      expect(rows.at(-1)?.["old_value"]).toBe("unreadable");
    });

    it("stores none when the body sends null", async () => {
      await setTestSettingValue(harness.handle, KEY, READY_AND_LABELLED);

      const res = await save(buildApp(), await signInOperator(), {
        value: null,
        readRevision: await readRevision(),
      });

      expect(res.status).toBe(200);
      expect(await readStored()).toBeNull();
    });

    it("refuses a block the instance check refuses and stores nothing", async () => {
      const app = buildApp();
      const cookie = await signInOperator();

      const paths = await save(app, cookie, {
        value: { paths: ["src/**"] },
        readRevision: "0",
      });
      const lonelyAny = await save(app, cookie, {
        value: { any: { labels: ["ready"] } },
        readRevision: "0",
      });

      expect(paths.status).toBe(400);
      expect(await readCode(paths)).toBe(
        ApiErrorCodes.TRIGGER_CONDITIONS_INVALID,
      );
      expect(lonelyAny.status).toBe(400);
      expect(await readStored()).toBeUndefined();
      const rows = await readAuditRows();
      expect(rows.map((row) => row["outcome"])).toEqual(["denied", "denied"]);
    });

    it("answers invalid-request for a body of the wrong shape", async () => {
      const res = await save(buildApp(), await signInOperator(), {
        value: "off",
      });

      expect(res.status).toBe(400);
      expect(await readCode(res)).toBe(ApiErrorCodes.INVALID_REQUEST);
    });

    it("never asks for the host passphrase", async () => {
      const app = buildApp({
        settingsPassphrase: createSettingsPassphrase("correct horse battery"),
      });

      const res = await save(app, await signInOperator(), {
        value: "off",
        readRevision: "0",
      });

      expect(res.status).toBe(200);
      expect(await readStored()).toBe("off");
    });

    it("answers 409 when the block changed after the Operator read it", async () => {
      const pageRead = await readRevision();
      await setTestSettingValue(harness.handle, KEY, "off");

      const res = await save(buildApp(), await signInOperator(), {
        value: READY_AND_LABELLED,
        readRevision: pageRead,
      });

      expect(res.status).toBe(409);
      expect(await readCode(res)).toBe(
        ApiErrorCodes.SETTING_CHANGED_SINCE_READ,
      );
      expect(await readStored()).toBe("off");
    });

    it("records how many conditions were set before and after, no values", async () => {
      const app = buildApp();
      const cookie = await signInOperator();

      await save(app, cookie, {
        value: READY_AND_LABELLED,
        readRevision: "0",
      });
      await save(app, cookie, {
        value: "off",
        readRevision: await readRevision(),
      });

      expect(await readAuditRows()).toEqual([
        {
          operation: "set-trigger-conditions",
          outcome: "ok",
          setting: KEY,
          old_value: "none",
          new_value: 4,
        },
        {
          operation: "set-trigger-conditions",
          outcome: "ok",
          setting: KEY,
          old_value: 4,
          new_value: "off",
        },
      ]);
    });
  });
});
