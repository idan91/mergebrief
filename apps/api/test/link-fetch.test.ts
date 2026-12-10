// Link fetching over PGlite: who may save it, the form stored as two values
// and one row per host, the refusals that never cost a passphrase try, the
// passphrase a loosening save asks for, and what the audit row keeps.
import {
  ApiErrorCodes,
  LinkFetchBounds,
  SETTINGS_PASSPHRASE_HEADER,
  encodeSettingsPassphrase,
  type LinkFetchSavedResponse,
} from "contract";
import { makeFakeGitHub } from "github/testing";
import {
  SettingChangeKinds,
  createInstanceSettingsStore,
  type KeyProvider,
} from "persistence";
import { setTestSettingValue } from "persistence/testing";
import { AccessLevels } from "types";
import { InstanceConfigKeys } from "types/instance-config";
import { beforeEach, describe, expect, it } from "vitest";
import { createApp, type ApiApp, type AppDeps } from "../src/index";
import { createSettingsPassphrase } from "../src/instance-settings/settings-passphrase";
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

const PATH = "/api/instance-settings/link-fetch";
const MODE = InstanceConfigKeys.LINK_FETCH_MODE;
const HOSTS = InstanceConfigKeys.LINK_FETCH_HOSTS;
const MAX_CHARS = InstanceConfigKeys.LINK_FETCH_MAX_CHARS;
const OPERATOR_IDS: ReadonlySet<bigint> = new Set([BigInt(REVIEWER_ID)]);
const SIXTEEN_MINUTES_MS = 16 * 60_000;
const PASSPHRASE = "correct horse battery";
const NOT_AN_OPERATOR = { id: 4100n, login: "cara" };

const DOCS = {
  mode: "allowlist",
  hosts: ["docs.example.com"],
  maxTotalChars: 40_000,
};

interface StoredForm {
  readonly mode: unknown;
  readonly maxTotalChars: unknown;
  readonly hosts: readonly string[] | undefined;
}

describe("link fetching", () => {
  const harness = registerSharedPglite();
  let kp: KeyProvider;

  beforeEach(() => {
    kp = createKeyProvider();
  });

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

  async function signInOperator(): Promise<string> {
    const { cookie } = await seedSignIn(harness.handle, kp);
    return cookie;
  }

  async function readRevision(): Promise<string> {
    const revision = await createInstanceSettingsStore(
      harness.handle,
    ).readRevision();
    return String(revision);
  }

  async function readStoredForm(): Promise<StoredForm> {
    const reading = await createInstanceSettingsStore(harness.handle).read();
    return {
      mode: reading.settings.get(MODE),
      maxTotalChars: reading.settings.get(MAX_CHARS),
      hosts: reading.entries.get(HOSTS)?.map((entry) => entry.entryKey),
    };
  }

  /** Stores a form as a save would, with nobody saving it. */
  async function seedForm(
    mode: string,
    hosts: readonly string[] = [],
  ): Promise<void> {
    const store = createInstanceSettingsStore(harness.handle);
    const saved = await store.saveChanges({
      changes: [
        { kind: SettingChangeKinds.SET_VALUE, key: MODE, value: mode },
        { kind: SettingChangeKinds.SET_VALUE, key: MAX_CHARS, value: 40_000 },
        ...hosts.map((host) => ({
          kind: SettingChangeKinds.ADD_ENTRY,
          listKey: HOSTS,
          entryKey: host,
          value: null,
        })),
      ],
      readRevision: await store.readRevision(),
    });
    if (!saved.ok) {
      throw new Error(`fixture save refused: ${saved.error}`);
    }
  }

  async function readCode(res: Response): Promise<unknown> {
    const body: unknown = await res.json();
    if (typeof body !== "object" || body === null) {
      return undefined;
    }
    return "code" in body ? body.code : undefined;
  }

  async function readWrongTries(): Promise<unknown[]> {
    const rows = await harness.raw(
      "select wrong_tries from settings_passphrase_lock",
    );
    return rows.map((row) => row["wrong_tries"]);
  }

  async function readAuditRows(): Promise<Record<string, unknown>[]> {
    return harness.raw(
      `select outcome, metadata->>'setting' as setting,
              metadata->'old_value' as old_value,
              metadata->'new_value' as new_value
         from audit_log
        where operation = 'set-link-fetch'
        order by id`,
    );
  }

  async function saveForm(
    app: ApiApp,
    body: unknown,
    options: { readonly cookie?: string; readonly passphrase?: string } = {},
  ): Promise<Response> {
    const headers: Record<string, string> = {
      ...SAME_ORIGIN_HEADERS,
      Cookie: `__Host-mergebrief_session=${options.cookie ?? (await signInOperator())}`,
      "content-type": "application/json",
    };
    if (options.passphrase !== undefined) {
      headers[SETTINGS_PASSPHRASE_HEADER] = encodeSettingsPassphrase(
        options.passphrase,
      );
    }
    return app.request(PATH, {
      method: "PUT",
      headers,
      body: JSON.stringify(body),
    });
  }

  async function saveValue(
    app: ApiApp,
    value: unknown,
    passphrase?: string,
  ): Promise<Response> {
    const body = { value, readRevision: await readRevision() };
    return passphrase === undefined
      ? saveForm(app, body)
      : saveForm(app, body, { passphrase });
  }

  describe("who may save", () => {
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
        body: JSON.stringify({ value: { mode: "off" }, readRevision: "0" }),
      });

      expect(res.status).toBe(403);
      expect(await readCode(res)).toBe(ApiErrorCodes.HUMAN_ONLY);
      expect(await readRevision()).toBe("0");
    });

    it("refuses a signed-in person who is no Operator", async () => {
      const { cookie } = await seedSignIn(harness.handle, kp, {
        reviewer: {
          id: brandReviewerId(NOT_AN_OPERATOR.id),
          login: NOT_AN_OPERATOR.login,
        },
      });

      const res = await saveForm(
        buildApp(),
        { value: { mode: "off" }, readRevision: "0" },
        { cookie },
      );

      expect(res.status).toBe(403);
      expect(await readCode(res)).toBe(ApiErrorCodes.OPERATOR_ONLY);
    });

    it("refuses a save on a sign-in older than 15 minutes", async () => {
      const later = buildApp({
        now: () => new Date(Date.now() + SIXTEEN_MINUTES_MS),
      });

      const res = await saveValue(later, { mode: "off" });

      expect(res.status).toBe(403);
      expect(await readCode(res)).toBe(ApiErrorCodes.SIGN_IN_TOO_OLD);
      expect(await readRevision()).toBe("0");
    });
  });

  describe("saving", () => {
    it("stores mode and budget as values and each host as a row, in one save", async () => {
      const value = {
        mode: "allowlist",
        hosts: ["docs.example.com", "wiki.example.org"],
        maxTotalChars: 12_000,
      };

      const res = await saveValue(buildApp(), value);

      expect(res.status).toBe(200);
      expect(res.headers.get("cache-control")).toBe("no-store");
      expect((await res.json()) as LinkFetchSavedResponse).toEqual({
        revision: "1",
        value,
      });
      expect(await readStoredForm()).toEqual({
        mode: "allowlist",
        maxTotalChars: 12_000,
        hosts: ["docs.example.com", "wiki.example.org"],
      });
    });

    it("adds and removes only the hosts that changed", async () => {
      await seedForm("allowlist", ["a.example.com", "b.example.com"]);
      const before = await createInstanceSettingsStore(harness.handle).read();
      const kept = before.entries.get(HOSTS)?.[1];

      const res = await saveValue(buildApp(), {
        ...DOCS,
        hosts: ["b.example.com", "c.example.com"],
      });

      expect(res.status).toBe(200);
      const after = await createInstanceSettingsStore(harness.handle).read();
      expect(after.revision).toBe(before.revision + 1n);
      expect(after.entries.get(HOSTS)).toEqual([
        kept,
        expect.objectContaining({ entryKey: "c.example.com" }),
      ]);
    });

    it("removes every host on a move away from the allowlist", async () => {
      await seedForm("allowlist", ["docs.example.com"]);

      const res = await saveValue(buildApp(), { mode: "off" });

      expect(res.status).toBe(200);
      expect(await readStoredForm()).toEqual({
        mode: "off",
        maxTotalChars: 40_000,
        hosts: [],
      });
    });

    it("stores a host sent twice once", async () => {
      const res = await saveValue(buildApp(), {
        ...DOCS,
        hosts: ["docs.example.com", "docs.example.com"],
      });

      expect(res.status).toBe(200);
      expect(
        ((await res.json()) as LinkFetchSavedResponse).value.hosts,
      ).toEqual(["docs.example.com"]);
      expect((await readStoredForm()).hosts).toEqual(["docs.example.com"]);
    });

    it("saves over a stored mode that does not parse", async () => {
      await setTestSettingValue(harness.handle, MODE, "everything");

      const res = await saveValue(buildApp(), { mode: "off" });

      expect(res.status).toBe(200);
      expect((await readStoredForm()).mode).toBe("off");
    });

    it("refuses a save that read the form before its last change", async () => {
      await seedForm("allowlist", ["docs.example.com"]);

      const res = await saveForm(buildApp(), {
        value: { mode: "off" },
        readRevision: "0",
      });

      expect(res.status).toBe(409);
      expect(await readCode(res)).toBe(
        ApiErrorCodes.SETTING_CHANGED_SINCE_READ,
      );
      expect((await readStoredForm()).mode).toBe("allowlist");
    });

    it("records the mode before and after on the audit row", async () => {
      await seedForm("off");

      await saveValue(buildApp(), DOCS);

      expect(await readAuditRows()).toEqual([
        {
          outcome: "ok",
          setting: "link-fetch",
          old_value: "off",
          new_value: "allowlist",
        },
      ]);
    });
  });

  describe("refusals before the save rules", () => {
    it.each([
      ["a body with no revision", { value: DOCS }],
      [
        "a body with a field it does not know",
        { value: DOCS, readRevision: "0", extra: 1 },
      ],
      ["a body that is no object", ["allowlist"]],
    ])("refuses %s with 400 invalid-request", async (_case, body) => {
      const res = await saveForm(buildApp(), body);

      expect(res.status).toBe(400);
      expect(await readCode(res)).toBe(ApiErrorCodes.INVALID_REQUEST);
    });

    it.each([
      ["a URL as a host", { ...DOCS, hosts: ["https://docs.example.com/"] }],
      ["a host with capitals", { ...DOCS, hosts: ["Docs.Example.com"] }],
      ["a wildcard host", { ...DOCS, hosts: ["*.example.com"] }],
      ["the allowlist with no host", { mode: "allowlist", hosts: [] }],
      ["hosts outside the allowlist", { mode: "public", hosts: ["a.example"] }],
      ["a mode it does not know", { mode: "everything" }],
      ["a form with no mode", { maxTotalChars: 9000 }],
      ["a budget of zero", { mode: "off", maxTotalChars: 0 }],
      [
        "more hosts than the bound",
        {
          mode: "allowlist",
          hosts: Array.from(
            { length: LinkFetchBounds.MAX_HOSTS + 1 },
            (_, index) => `host-${index}.example.com`,
          ),
        },
      ],
    ])(
      "refuses %s with 400, storing nothing and counting no passphrase try",
      async (_case, value) => {
        const res = await saveValue(buildGuardedApp(), value, "guess");

        expect(res.status).toBe(400);
        expect(await readCode(res)).toBe(ApiErrorCodes.LINK_FETCH_INVALID);
        expect(await readRevision()).toBe("0");
        expect(await readWrongTries()).not.toContain(1);
      },
    );

    it("refuses a bad host before the sign-in age", async () => {
      const later = buildApp({
        now: () => new Date(Date.now() + SIXTEEN_MINUTES_MS),
      });

      const res = await saveValue(later, {
        ...DOCS,
        hosts: ["docs.example.com:443"],
      });

      expect(res.status).toBe(400);
      expect(await readCode(res)).toBe(ApiErrorCodes.LINK_FETCH_INVALID);
    });
  });

  describe("when a save needs the host passphrase", () => {
    it.each([
      ["a move to public", "off", [], { mode: "public" }],
      ["a move from off to an allowlist", "off", [], DOCS],
      [
        "a new host beside a removed one",
        "allowlist",
        ["docs.example.com"],
        { ...DOCS, hosts: ["wiki.example.org"] },
      ],
    ])(
      "asks for it on %s and stores nothing without it",
      async (_case, mode, hosts, value) => {
        await seedForm(mode, hosts);
        const before = await readStoredForm();

        const res = await saveValue(buildGuardedApp(), value);

        expect(res.status).toBe(403);
        expect(await readCode(res)).toBe(
          ApiErrorCodes.SETTINGS_PASSPHRASE_REQUIRED,
        );
        expect(await readStoredForm()).toEqual(before);
      },
    );

    it("takes a loosening save with the right passphrase", async () => {
      await seedForm("off");

      const res = await saveValue(
        buildGuardedApp(),
        { mode: "public" },
        PASSPHRASE,
      );

      expect(res.status).toBe(200);
      expect((await readStoredForm()).mode).toBe("public");
    });

    it("reads a stored mode that does not parse as off, so public still asks", async () => {
      await setTestSettingValue(harness.handle, MODE, "everything");

      const res = await saveValue(buildGuardedApp(), { mode: "public" });

      expect(await readCode(res)).toBe(
        ApiErrorCodes.SETTINGS_PASSPHRASE_REQUIRED,
      );
    });

    it.each([
      ["a narrower mode", "public", [], { mode: "off" }],
      [
        "a removed host",
        "allowlist",
        ["docs.example.com", "wiki.example.org"],
        DOCS,
      ],
      [
        "the budget alone",
        "public",
        [],
        { mode: "public", maxTotalChars: 9000 },
      ],
    ])("never asks for it on %s", async (_case, mode, hosts, value) => {
      await seedForm(mode, hosts);

      const res = await saveValue(buildGuardedApp(), value);

      expect(res.status).toBe(200);
    });
  });
});
