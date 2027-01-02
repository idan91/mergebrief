import { ApiErrorCodes, type TriggerConditionsView } from "contract";
import { setTestSettingValue } from "persistence/testing";
import { InstanceConfigKeys } from "types";
import { describe, expect, it } from "vitest";
import type { ApiApp } from "../src/index";
import { registerSharedPglite } from "./shared-pglite";
import { readWireCode } from "./wire-code";
import {
  createInstanceSettingsWorld,
  buildSettingsHeaders,
  buildStoredSettingValues,
} from "./instance-settings-world";

const PATH = "/api/instance-settings/trigger-conditions";
const KEY = InstanceConfigKeys.TRIGGER_CONDITIONS;
const SIXTEEN_MINUTES_MS = 16 * 60_000;

const READY_AND_LABELLED = {
  readyForReview: "on",
  labels: ["ready"],
  any: { bots: { coderabbit: "approved" }, ci: "required" },
};

describe("the instance's trigger conditions", () => {
  const harness = registerSharedPglite();
  const {
    buildApp,
    buildGuardedApp,
    signInOperator,
    readRevision,
    readStored,
  } = createInstanceSettingsWorld(harness, () => ({
    settingValues: buildStoredSettingValues(harness.handle),
  }));

  function save(app: ApiApp, cookie: string, body: unknown) {
    return app.request(PATH, {
      method: "PUT",
      headers: buildSettingsHeaders(cookie),
      body: JSON.stringify(body),
    });
  }

  function read(app: ApiApp, cookie: string) {
    return app.request(PATH, { headers: buildSettingsHeaders(cookie) });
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
      expect(await readWireCode(res)).toBe(ApiErrorCodes.SIGN_IN_TOO_OLD);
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
      expect(await readStored(KEY)).toEqual(READY_AND_LABELLED);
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
      expect(await readStored(KEY)).toEqual(READY_AND_LABELLED);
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
      expect(await readStored(KEY)).toBeNull();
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
      expect(await readWireCode(paths)).toBe(
        ApiErrorCodes.TRIGGER_CONDITIONS_INVALID,
      );
      expect(lonelyAny.status).toBe(400);
      expect(await readStored(KEY)).toBeUndefined();
      const rows = await readAuditRows();
      expect(rows.map((row) => row["outcome"])).toEqual(["denied", "denied"]);
    });

    it("answers invalid-request for a body of the wrong shape", async () => {
      const res = await save(buildApp(), await signInOperator(), {
        value: "off",
      });

      expect(res.status).toBe(400);
      expect(await readWireCode(res)).toBe(ApiErrorCodes.INVALID_REQUEST);
    });

    it("never asks for the host passphrase", async () => {
      const app = buildGuardedApp();

      const res = await save(app, await signInOperator(), {
        value: "off",
        readRevision: "0",
      });

      expect(res.status).toBe(200);
      expect(await readStored(KEY)).toBe("off");
    });

    it("answers 409 when the block changed after the Operator read it", async () => {
      const pageRead = await readRevision();
      await setTestSettingValue(harness.handle, KEY, "off");

      const res = await save(buildApp(), await signInOperator(), {
        value: READY_AND_LABELLED,
        readRevision: pageRead,
      });

      expect(res.status).toBe(409);
      expect(await readWireCode(res)).toBe(
        ApiErrorCodes.SETTING_CHANGED_SINCE_READ,
      );
      expect(await readStored(KEY)).toBe("off");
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
