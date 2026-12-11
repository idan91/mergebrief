// The attachment limits, the two retention windows and the update check
// switch over PGlite: what each save checks, when it needs the host
// passphrase, what the audit row keeps, and that a retention save deletes
// nothing itself.
import {
  ApiErrorCodes,
  SETTINGS_PASSPHRASE_HEADER,
  encodeSettingsPassphrase,
  type AttachmentLimitsSavedResponse,
  type RetentionSavedResponse,
  type UpdateCheckSavedResponse,
} from "contract";
import { makeFakeGitHub } from "github/testing";
import {
  createInstanceSettingsReader,
  createInstanceSettingsStore,
  createTenantRepository,
  type KeyProvider,
} from "persistence";
import { setTestSettingValue } from "persistence/testing";
import { InstanceConfigKeys } from "types/instance-config";
import { RetentionCeilingDays } from "types/instance-settings";
import { PrStates } from "types/pull-requests";
import { beforeEach, describe, expect, it } from "vitest";
import { createApp, type ApiApp, type AppDeps } from "../src/index";
import { createSettingsPassphrase } from "../src/instance-settings/settings-passphrase";
import { createSettingsSettingValues } from "../src/instance-settings/setting-values";
import { testLogger } from "./logging";
import {
  REVIEWER_ID,
  SAME_ORIGIN_HEADERS,
  SECRET,
  brandRepoId,
  createKeyProvider,
} from "./fixtures";
import {
  buildFakeAuthDeps,
  buildFakeInstallationDeps,
} from "./reviewer-github";
import { CTX, REPO_ID } from "./session/fixtures";
import { seedSignIn } from "./sign-in";
import { registerSharedPglite } from "./shared-pglite";

const ROOT = "/api/instance-settings";
const ATTACHMENTS_PATH = `${ROOT}/attachments`;
const PULL_REQUEST_RETENTION_PATH = `${ROOT}/pull-request-retention`;
const AUDIT_RETENTION_PATH = `${ROOT}/audit-retention`;
const UPDATE_CHECK_PATH = `${ROOT}/update-check`;
const OPERATOR_IDS: ReadonlySet<bigint> = new Set([BigInt(REVIEWER_ID)]);
const PASSPHRASE = "correct horse battery";
const LONG_AGO = new Date("2020-01-01T00:00:00Z");
const LIMITS = {
  quotaFiles: 4,
  quotaMb: 50,
  quotaWindowMinutes: 30,
  mediaMaxMb: 250,
};

interface Save {
  readonly cookie: string;
  readonly body: unknown;
  readonly passphrase?: string;
}

describe("the attachment limits, retention and the update check", () => {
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
      `select operation, outcome, metadata->>'setting' as setting,
              metadata->'old_value' as old_value,
              metadata->'new_value' as new_value,
              metadata->>'reason' as reason
         from audit_log
        where operation like 'set-%'
        order by id`,
    );
  }

  async function seedClosedPullRequest(): Promise<void> {
    await createTenantRepository(harness.handle, CTX).pullRequests.upsert({
      repoId: brandRepoId(BigInt(REPO_ID)),
      prNumber: 7,
      repoSlug: "acme/widgets",
      state: PrStates.CLOSED,
      closedAt: LONG_AGO,
    });
  }

  async function countRows(table: string): Promise<number> {
    const rows = await harness.raw(`select count(*)::int as n from ${table}`);
    return Number(rows[0]?.["n"]);
  }

  describe("saving a retention window", () => {
    it("stores a window and answers the new revision and value", async () => {
      const app = buildApp();
      const cookie = await signInOperator();

      const res = await save(app, PULL_REQUEST_RETENTION_PATH, {
        cookie,
        body: { value: 90, readRevision: await readRevision() },
      });

      expect(res.status).toBe(200);
      expect(res.headers.get("cache-control")).toBe("no-store");
      const body = (await res.json()) as RetentionSavedResponse;
      expect(body).toEqual({ revision: await readRevision(), value: 90 });
      expect(await readStored(InstanceConfigKeys.PULL_REQUEST_RETENTION)).toBe(
        90,
      );
    });

    it("deletes nothing at the save: the next nightly purge does", async () => {
      const app = buildApp();
      const cookie = await signInOperator();
      await seedClosedPullRequest();
      await harness.raw(
        `insert into audit_log
           (operation, outcome, actor_type, source, installation_id, occurred_at)
         values ('read-brief', 'ok', 'system', 'url', null, $1)`,
        [LONG_AGO],
      );
      const pullRequests = await countRows("pull_request");
      const auditRows = await countRows("audit_log");

      const short = await save(app, PULL_REQUEST_RETENTION_PATH, {
        cookie,
        body: { value: 1, readRevision: await readRevision() },
      });
      const audit = await save(app, AUDIT_RETENTION_PATH, {
        cookie,
        body: { value: 30, readRevision: await readRevision() },
      });

      expect(short.status).toBe(200);
      expect(audit.status).toBe(200);
      expect(await countRows("pull_request")).toBe(pullRequests);
      // Each save adds its own audit row and removes none.
      expect(await countRows("audit_log")).toBe(auditRows + 2);
    });

    it("stores forever as null", async () => {
      const app = buildApp();
      const cookie = await signInOperator();
      await setTestSettingValue(
        harness.handle,
        InstanceConfigKeys.AUDIT_RETENTION,
        90,
      );

      const res = await save(app, AUDIT_RETENTION_PATH, {
        cookie,
        body: { value: null, readRevision: await readRevision() },
      });

      expect(res.status).toBe(200);
      expect(await readStored(InstanceConfigKeys.AUDIT_RETENTION)).toBeNull();
    });

    it.each([
      [AUDIT_RETENTION_PATH, 29],
      [AUDIT_RETENTION_PATH, 0],
      [AUDIT_RETENTION_PATH, 30.5],
      [AUDIT_RETENTION_PATH, "90"],
      [PULL_REQUEST_RETENTION_PATH, 0],
      [PULL_REQUEST_RETENTION_PATH, -3],
      [PULL_REQUEST_RETENTION_PATH, 1.5],
      [PULL_REQUEST_RETENTION_PATH, { days: 7 }],
      [AUDIT_RETENTION_PATH, RetentionCeilingDays.AUDIT + 1],
      [PULL_REQUEST_RETENTION_PATH, 999_999_999],
    ])("refuses %s %j with 400 retention-days-invalid", async (path, value) => {
      const app = buildApp();
      const cookie = await signInOperator();

      const res = await save(app, path, {
        cookie,
        body: { value, readRevision: await readRevision() },
      });

      expect(res.status).toBe(400);
      expect(await readCode(res)).toBe(ApiErrorCodes.RETENTION_DAYS_INVALID);
      expect(await readStored(InstanceConfigKeys.AUDIT_RETENTION)).toBe(
        undefined,
      );
      expect(await readStored(InstanceConfigKeys.PULL_REQUEST_RETENTION)).toBe(
        undefined,
      );
    });

    it("takes the audit floor of 30 days", async () => {
      const app = buildApp();
      const cookie = await signInOperator();

      const res = await save(app, AUDIT_RETENTION_PATH, {
        cookie,
        body: { value: 30, readRevision: await readRevision() },
      });

      expect(res.status).toBe(200);
      expect(await readStored(InstanceConfigKeys.AUDIT_RETENTION)).toBe(30);
    });

    it("refuses a body of the wrong shape with 400 invalid-request", async () => {
      const app = buildApp();
      const cookie = await signInOperator();

      const res = await save(app, AUDIT_RETENTION_PATH, {
        cookie,
        body: { value: 90 },
      });

      expect(res.status).toBe(400);
      expect(await readCode(res)).toBe(ApiErrorCodes.INVALID_REQUEST);
    });

    it("answers 409 when the window changed after the Operator read it", async () => {
      const app = buildApp();
      const cookie = await signInOperator();
      const pageRead = await readRevision();
      await setTestSettingValue(
        harness.handle,
        InstanceConfigKeys.PULL_REQUEST_RETENTION,
        60,
      );

      const res = await save(app, PULL_REQUEST_RETENTION_PATH, {
        cookie,
        body: { value: 90, readRevision: pageRead },
      });

      expect(res.status).toBe(409);
      expect(await readCode(res)).toBe(
        ApiErrorCodes.SETTING_CHANGED_SINCE_READ,
      );
      expect(await readStored(InstanceConfigKeys.PULL_REQUEST_RETENTION)).toBe(
        60,
      );
    });

    it("records the old and new window on the audit row, forever as a word", async () => {
      const app = buildApp();
      const cookie = await signInOperator();

      await save(app, AUDIT_RETENTION_PATH, {
        cookie,
        body: { value: 365, readRevision: await readRevision() },
      });
      await save(app, AUDIT_RETENTION_PATH, {
        cookie,
        body: { value: null, readRevision: await readRevision() },
      });

      expect(await readAuditRows()).toEqual([
        {
          operation: "set-audit-retention",
          outcome: "ok",
          setting: InstanceConfigKeys.AUDIT_RETENTION,
          old_value: "forever",
          new_value: 365,
          reason: null,
        },
        {
          operation: "set-audit-retention",
          outcome: "ok",
          setting: InstanceConfigKeys.AUDIT_RETENTION,
          old_value: 365,
          new_value: "forever",
          reason: null,
        },
      ]);
    });
  });

  describe("a retention window on an instance with a host passphrase", () => {
    it("asks a shorter window for the passphrase and stores nothing", async () => {
      const app = buildGuardedApp();
      const cookie = await signInOperator();
      await setTestSettingValue(
        harness.handle,
        InstanceConfigKeys.PULL_REQUEST_RETENTION,
        90,
      );

      const res = await save(app, PULL_REQUEST_RETENTION_PATH, {
        cookie,
        body: { value: 30, readRevision: await readRevision() },
      });

      expect(res.status).toBe(403);
      expect(await readCode(res)).toBe(
        ApiErrorCodes.SETTINGS_PASSPHRASE_REQUIRED,
      );
      expect(await readStored(InstanceConfigKeys.PULL_REQUEST_RETENTION)).toBe(
        90,
      );
    });

    it("asks a first window, after forever, for the passphrase", async () => {
      const app = buildGuardedApp();
      const cookie = await signInOperator();

      const res = await save(app, AUDIT_RETENTION_PATH, {
        cookie,
        body: { value: 3650, readRevision: await readRevision() },
      });

      expect(res.status).toBe(403);
      expect(await readCode(res)).toBe(
        ApiErrorCodes.SETTINGS_PASSPHRASE_REQUIRED,
      );
      expect(await readStored(InstanceConfigKeys.AUDIT_RETENTION)).toBe(
        undefined,
      );
    });

    it("shortens the window when the save carries the passphrase", async () => {
      const app = buildGuardedApp();
      const cookie = await signInOperator();

      const res = await save(app, PULL_REQUEST_RETENTION_PATH, {
        cookie,
        body: { value: 30, readRevision: await readRevision() },
        passphrase: PASSPHRASE,
      });

      expect(res.status).toBe(200);
      expect(await readStored(InstanceConfigKeys.PULL_REQUEST_RETENTION)).toBe(
        30,
      );
    });

    it("lengthens the window, or keeps forever, with no passphrase", async () => {
      const app = buildGuardedApp();
      const cookie = await signInOperator();
      await setTestSettingValue(
        harness.handle,
        InstanceConfigKeys.PULL_REQUEST_RETENTION,
        30,
      );

      const longer = await save(app, PULL_REQUEST_RETENTION_PATH, {
        cookie,
        body: { value: 90, readRevision: await readRevision() },
      });
      const forever = await save(app, PULL_REQUEST_RETENTION_PATH, {
        cookie,
        body: { value: null, readRevision: await readRevision() },
      });

      expect(longer.status).toBe(200);
      expect(forever.status).toBe(200);
      expect(
        await readStored(InstanceConfigKeys.PULL_REQUEST_RETENTION),
      ).toBeNull();
    });

    it("saves an unchanged window with no passphrase", async () => {
      const app = buildGuardedApp();
      const cookie = await signInOperator();
      await setTestSettingValue(
        harness.handle,
        InstanceConfigKeys.AUDIT_RETENTION,
        90,
      );

      const res = await save(app, AUDIT_RETENTION_PATH, {
        cookie,
        body: { value: 90, readRevision: await readRevision() },
      });

      expect(res.status).toBe(200);
    });

    it("judges an unparseable stored window as forever, so any window asks", async () => {
      const app = buildGuardedApp();
      const cookie = await signInOperator();
      await setTestSettingValue(
        harness.handle,
        InstanceConfigKeys.AUDIT_RETENTION,
        "keep-a-month",
      );

      const res = await save(app, AUDIT_RETENTION_PATH, {
        cookie,
        body: { value: 3650, readRevision: await readRevision() },
      });

      expect(res.status).toBe(403);
      expect(await readCode(res)).toBe(
        ApiErrorCodes.SETTINGS_PASSPHRASE_REQUIRED,
      );
      expect(await readAuditRows()).toEqual([
        expect.objectContaining({
          outcome: "denied",
          old_value: "unreadable",
          new_value: 3650,
        }),
      ]);
    });
  });

  describe("saving the attachment limits", () => {
    it("stores all four and answers the new revision and form", async () => {
      const app = buildApp();
      const cookie = await signInOperator();

      const res = await save(app, ATTACHMENTS_PATH, {
        cookie,
        body: { value: LIMITS, readRevision: await readRevision() },
      });

      expect(res.status).toBe(200);
      expect(res.headers.get("cache-control")).toBe("no-store");
      const body = (await res.json()) as AttachmentLimitsSavedResponse;
      expect(body).toEqual({ revision: await readRevision(), value: LIMITS });
      expect(await readStored(InstanceConfigKeys.ATTACHMENT_FILES)).toBe(4);
      expect(await readStored(InstanceConfigKeys.ATTACHMENT_MEGABYTES)).toBe(
        50,
      );
      expect(await readStored(InstanceConfigKeys.ATTACHMENT_WINDOW)).toBe(30);
      expect(await readStored(InstanceConfigKeys.MEDIA_MAX_MEGABYTES)).toBe(
        250,
      );
    });

    it.each([
      ["a window under one file's megabytes", { ...LIMITS, quotaMb: 9 }],
      ["no files", { ...LIMITS, quotaFiles: 0 }],
      ["a part of a minute", { ...LIMITS, quotaWindowMinutes: 2.5 }],
      ["a limit as text", { ...LIMITS, mediaMaxMb: "250" }],
      ["a missing limit", { quotaFiles: 4, quotaMb: 50, mediaMaxMb: 250 }],
      ["a key it does not know", { ...LIMITS, maxFiles: 3 }],
    ])(
      "refuses %s with 400 attachment-limits-invalid",
      async (_case, value) => {
        const app = buildApp();
        const cookie = await signInOperator();

        const res = await save(app, ATTACHMENTS_PATH, {
          cookie,
          body: { value, readRevision: await readRevision() },
        });

        expect(res.status).toBe(400);
        expect(await readCode(res)).toBe(
          ApiErrorCodes.ATTACHMENT_LIMITS_INVALID,
        );
        expect(
          await readStored(InstanceConfigKeys.ATTACHMENT_FILES),
        ).toBeUndefined();
      },
    );

    it("never asks for the passphrase", async () => {
      const app = buildGuardedApp();
      const cookie = await signInOperator();

      const res = await save(app, ATTACHMENTS_PATH, {
        cookie,
        body: {
          value: { ...LIMITS, quotaFiles: 1000 },
          readRevision: await readRevision(),
        },
      });

      expect(res.status).toBe(200);
    });

    it("answers 409 when one limit changed after the Operator read it", async () => {
      const app = buildApp();
      const cookie = await signInOperator();
      const pageRead = await readRevision();
      await setTestSettingValue(
        harness.handle,
        InstanceConfigKeys.ATTACHMENT_WINDOW,
        5,
      );

      const res = await save(app, ATTACHMENTS_PATH, {
        cookie,
        body: { value: LIMITS, readRevision: pageRead },
      });

      expect(res.status).toBe(409);
      expect(await readCode(res)).toBe(
        ApiErrorCodes.SETTING_CHANGED_SINCE_READ,
      );
      expect(await readStored(InstanceConfigKeys.ATTACHMENT_WINDOW)).toBe(5);
      expect(
        await readStored(InstanceConfigKeys.ATTACHMENT_FILES),
      ).toBeUndefined();
    });

    it("names the form on the audit row, with no value", async () => {
      const app = buildApp();
      const cookie = await signInOperator();

      await save(app, ATTACHMENTS_PATH, {
        cookie,
        body: { value: LIMITS, readRevision: await readRevision() },
      });

      expect(await readAuditRows()).toEqual([
        {
          operation: "set-attachment-limits",
          outcome: "ok",
          setting: "attachments",
          old_value: null,
          new_value: null,
          reason: null,
        },
      ]);
    });
  });

  describe("saving the update check switch", () => {
    it("turns the check off with no passphrase, recording on and off", async () => {
      const app = buildGuardedApp();
      const cookie = await signInOperator();

      const res = await save(app, UPDATE_CHECK_PATH, {
        cookie,
        body: { value: false, readRevision: await readRevision() },
      });

      expect(res.status).toBe(200);
      const body = (await res.json()) as UpdateCheckSavedResponse;
      expect(body).toEqual({ revision: await readRevision(), value: false });
      expect(await readStored(InstanceConfigKeys.UPDATE_CHECK)).toBe(false);
      expect(await readAuditRows()).toEqual([
        {
          operation: "set-update-check",
          outcome: "ok",
          setting: InstanceConfigKeys.UPDATE_CHECK,
          old_value: "on",
          new_value: "off",
          reason: null,
        },
      ]);
    });

    it("refuses a value that is not true or false with 400 invalid-request", async () => {
      const app = buildApp();
      const cookie = await signInOperator();

      const res = await save(app, UPDATE_CHECK_PATH, {
        cookie,
        body: { value: "off", readRevision: await readRevision() },
      });

      expect(res.status).toBe(400);
      expect(await readCode(res)).toBe(ApiErrorCodes.INVALID_REQUEST);
      expect(await readStored(InstanceConfigKeys.UPDATE_CHECK)).toBeUndefined();
    });
  });
});
