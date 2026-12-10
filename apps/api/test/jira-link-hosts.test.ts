// The Jira site's link hosts over PGlite: who may save the list, the list
// stored as one value, the refusals the file's own check makes, and a save
// that never asks for the host passphrase or the Jira token.
import {
  ApiErrorCodes,
  SETTINGS_PASSPHRASE_HEADER,
  encodeSettingsPassphrase,
  type JiraLinkHostsSavedResponse,
} from "contract";
import { makeFakeGitHub } from "github/testing";
import { createInstanceSettingsStore, type KeyProvider } from "persistence";
import { setTestSettingValue } from "persistence/testing";
import { AccessLevels } from "types";
import { JiraLinkHostLimits } from "types/connections";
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

const PATH = "/api/instance-settings/connections/jira/link-hosts";
const KEY = InstanceConfigKeys.JIRA_LINK_HOSTS;
const OPERATOR_IDS: ReadonlySet<bigint> = new Set([BigInt(REVIEWER_ID)]);
const SIXTEEN_MINUTES_MS = 16 * 60_000;
const PASSPHRASE = "correct horse battery";
const NOT_AN_OPERATOR = { id: 4100n, login: "cara" };

describe("the Jira site's link hosts", () => {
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

  async function readWrongTries(): Promise<unknown[]> {
    const rows = await harness.raw(
      "select wrong_tries from settings_passphrase_lock",
    );
    return rows.map((row) => row["wrong_tries"]);
  }

  function readAuditRows(): Promise<Record<string, unknown>[]> {
    return harness.raw(
      `select outcome, metadata->>'setting' as setting,
              metadata->'old_value' as old_value,
              metadata->'new_value' as new_value
         from audit_log
        where operation = 'set-jira-link-hosts'
        order by id`,
    );
  }

  async function saveBody(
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

  async function saveHosts(
    app: ApiApp,
    hosts: unknown,
    passphrase?: string,
  ): Promise<Response> {
    const body = { hosts, readRevision: await readRevision() };
    return passphrase === undefined
      ? saveBody(app, body)
      : saveBody(app, body, { passphrase });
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
        body: JSON.stringify({ hosts: [], readRevision: "0" }),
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

      const res = await saveBody(
        buildApp(),
        { hosts: [], readRevision: "0" },
        { cookie },
      );

      expect(res.status).toBe(403);
      expect(await readCode(res)).toBe(ApiErrorCodes.OPERATOR_ONLY);
    });

    it("refuses a save on a sign-in older than 15 minutes", async () => {
      const later = buildApp({
        now: () => new Date(Date.now() + SIXTEEN_MINUTES_MS),
      });

      const res = await saveHosts(later, ["jira.acme.com"]);

      expect(res.status).toBe(403);
      expect(await readCode(res)).toBe(ApiErrorCodes.SIGN_IN_TOO_OLD);
      expect(await readRevision()).toBe("0");
    });
  });

  describe("saving", () => {
    it("stores the list lowercased and answers it with the revision", async () => {
      const res = await saveHosts(buildApp(), ["Jira.Acme.com", "tix.acme.io"]);
      const body = (await res.json()) as JiraLinkHostsSavedResponse;

      expect(res.status).toBe(200);
      expect(body).toEqual({
        revision: await readRevision(),
        hosts: ["jira.acme.com", "tix.acme.io"],
      });
      expect(await readStored()).toEqual(["jira.acme.com", "tix.acme.io"]);
      expect(res.headers.get("cache-control")).toBe("no-store");
    });

    it("saves an empty list", async () => {
      await setTestSettingValue(harness.handle, KEY, ["jira.acme.com"]);

      const res = await saveHosts(buildApp(), []);

      expect(res.status).toBe(200);
      expect(await readStored()).toEqual([]);
    });

    it("saves without the host passphrase, whatever the list adds", async () => {
      const res = await saveHosts(buildGuardedApp(), ["jira.acme.com"]);

      expect(res.status).toBe(200);
      expect(await readWrongTries()).toEqual([]);
    });

    it("refuses a save that read the list before its last change", async () => {
      await setTestSettingValue(harness.handle, KEY, ["jira.acme.com"]);

      const res = await saveBody(buildApp(), {
        hosts: [],
        readRevision: "0",
      });

      expect(res.status).toBe(409);
      expect(await readCode(res)).toBe(
        ApiErrorCodes.SETTING_CHANGED_SINCE_READ,
      );
      expect(await readStored()).toEqual(["jira.acme.com"]);
    });

    it("records how many hosts the list held before and after", async () => {
      await setTestSettingValue(harness.handle, KEY, ["jira.acme.com"]);

      await saveHosts(buildApp(), ["jira.acme.com", "tix.acme.io"]);

      expect(await readAuditRows()).toEqual([
        {
          outcome: "ok",
          setting: "jira-link-hosts",
          old_value: "1",
          new_value: "2",
        },
      ]);
    });

    it("records a stored list that does not parse as unreadable", async () => {
      await setTestSettingValue(harness.handle, KEY, "jira.acme.com");

      await saveHosts(buildApp(), []);

      expect(await readAuditRows()).toMatchObject([
        { old_value: "unreadable", new_value: "0" },
      ]);
    });
  });

  describe("refusals before the save rules", () => {
    it.each([
      ["a body with no revision", { hosts: [] }],
      ["a body with no hosts", { readRevision: "0" }],
      [
        "a body with a field it does not know",
        { hosts: [], readRevision: "0", site: "acme" },
      ],
      ["hosts that are no list", { hosts: "jira.acme.com", readRevision: "0" }],
    ])("refuses %s with 400 invalid-request", async (_case, body) => {
      const res = await saveBody(buildApp(), body);

      expect(res.status).toBe(400);
      expect(await readCode(res)).toBe(ApiErrorCodes.INVALID_REQUEST);
    });

    it.each([
      ["a URL", ["https://jira.acme.com/"]],
      ["a port", ["jira.acme.com:8443"]],
      ["a site on atlassian.net", ["acme.atlassian.net"]],
      ["atlassian.net itself", ["atlassian.net"]],
      ["one host twice", ["jira.acme.com", "Jira.Acme.com"]],
      ["a bare label", ["jira"]],
      [
        "more hosts than the bound",
        Array.from(
          { length: JiraLinkHostLimits.MAX_HOSTS + 1 },
          (_, index) => `host-${index}.acme.com`,
        ),
      ],
    ])(
      "refuses %s with 400, storing nothing and counting no passphrase try",
      async (_case, hosts) => {
        const res = await saveHosts(buildGuardedApp(), hosts, "guess");

        expect(res.status).toBe(400);
        expect(await readCode(res)).toBe(
          ApiErrorCodes.JIRA_LINK_HOSTS_INVALID,
        );
        expect(await readRevision()).toBe("0");
        expect(await readWrongTries()).not.toContain(1);
      },
    );
  });
});
