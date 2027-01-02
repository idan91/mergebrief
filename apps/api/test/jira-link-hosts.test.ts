// The Jira site's link hosts over PGlite: who may save the list, the list
// stored as one value, the refusals the file's own check makes, and a save
// that never asks for the host passphrase or the Jira token.
import { ApiErrorCodes, type JiraLinkHostsSavedResponse } from "contract";
import { setTestSettingValue } from "persistence/testing";
import { InstanceConfigKeys } from "types";
import { describe, expect, it } from "vitest";
import type { ApiApp } from "../src/index";
import { registerSharedPglite } from "./shared-pglite";
import { readWireCode } from "./wire-code";
import {
  createInstanceSettingsWorld,
  buildSettingsHeaders,
} from "./instance-settings-world";

const PATH = "/api/instance-settings/connections/jira/link-hosts";
const KEY = InstanceConfigKeys.JIRA_LINK_HOSTS;
const SIXTEEN_MINUTES_MS = 16 * 60_000;

describe("the Jira site's link hosts", () => {
  const harness = registerSharedPglite();
  const {
    buildApp,
    buildGuardedApp,
    signInOperator,
    readRevision,
    readStored,
    readWrongTries,
  } = createInstanceSettingsWorld(harness);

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
    const headers = buildSettingsHeaders(
      options.cookie ?? (await signInOperator()),
      options.passphrase,
    );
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
    it("refuses a save on a sign-in older than 15 minutes", async () => {
      const later = buildApp({
        now: () => new Date(Date.now() + SIXTEEN_MINUTES_MS),
      });

      const res = await saveHosts(later, ["jira.acme.com"]);

      expect(res.status).toBe(403);
      expect(await readWireCode(res)).toBe(ApiErrorCodes.SIGN_IN_TOO_OLD);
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
      expect(await readStored(KEY)).toEqual(["jira.acme.com", "tix.acme.io"]);
      expect(res.headers.get("cache-control")).toBe("no-store");
    });

    it("saves an empty list", async () => {
      await setTestSettingValue(harness.handle, KEY, ["jira.acme.com"]);

      const res = await saveHosts(buildApp(), []);

      expect(res.status).toBe(200);
      expect(await readStored(KEY)).toEqual([]);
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
      expect(await readWireCode(res)).toBe(
        ApiErrorCodes.SETTING_CHANGED_SINCE_READ,
      );
      expect(await readStored(KEY)).toEqual(["jira.acme.com"]);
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
      expect(await readWireCode(res)).toBe(ApiErrorCodes.INVALID_REQUEST);
    });

    it.each([
      ["a URL", ["https://jira.acme.com/"]],
      ["atlassian.net itself", ["atlassian.net"]],
      ["a bare label", ["jira"]],
    ])(
      "refuses %s with 400, storing nothing and counting no passphrase try",
      async (_case, hosts) => {
        const res = await saveHosts(buildGuardedApp(), hosts, "guess");

        expect(res.status).toBe(400);
        expect(await readWireCode(res)).toBe(
          ApiErrorCodes.JIRA_LINK_HOSTS_INVALID,
        );
        expect(await readRevision()).toBe("0");
        expect(await readWrongTries()).not.toContain(1);
      },
    );
  });
});
