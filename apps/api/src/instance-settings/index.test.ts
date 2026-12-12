// A settings save as a request sees it: the wire answer for each refusal, and
// an audit row for every save whatever `audit.privateWrites` says. No
// operation saves a setting yet, so the suite mounts the save on a bare
// router under an operation the table already carries.
import { ProductActionIds } from "contract";
import {
  createInstanceSettingsStore,
  SettingChangeKinds,
  type SettingChange,
} from "persistence";
import { AccessLevels, type Mutable } from "types";
import { describe, expect, it } from "vitest";
import { brandReviewerId, OPEN_POLICY, REVIEWER_ID } from "../../test/fixtures";
import { testLogger } from "../../test/logging";
import { registerSharedPglite } from "../../test/shared-pglite";
import type { AuthzEnv } from "../access/types";
import {
  createAuditMiddleware,
  stampAuditScope,
} from "../product-operations/audit";
import { productRouter } from "../product-operations/product-router";
import { createProductOperationRegistry } from "../product-operations/registry";
import type { RequestLogEnv } from "../request-logging";
import { AuthChannels, type AuthChannel } from "../routes/auth/session/types";
import { createErrorHandler } from "../shared-errors/on-error";
import { saveSettingForRequest } from "./index";
import type { OperatorSettingSave } from "./types";

const harness = registerSharedPglite();

const NOW = new Date("2026-12-10T12:00:00.000Z");
const MINUTE_MS = 60_000;
const OPERATOR = brandReviewerId(BigInt(REVIEWER_ID));
const SAVE_PATH = "/api/repos/1/pulls/1/session/chunks/c1/read";
const DAILY_CAP = "daily-cap";
const ALLOWED_USERS = "allowed-users";

interface Arrangement {
  readonly change: SettingChange;
  readonly readRevision?: bigint;
  readonly removedEntryKey?: string;
  readonly signedInMinutesAgo?: number;
  readonly channel?: AuthChannel;
  readonly operatorIds?: ReadonlySet<bigint>;
}

const RAISE_CAP: SettingChange = {
  kind: SettingChangeKinds.SET_VALUE,
  key: DAILY_CAP,
  value: 90,
};

const ADD_USER: SettingChange = {
  kind: SettingChangeKinds.ADD_ENTRY,
  listKey: ALLOWED_USERS,
  entryKey: "4100",
  value: { githubId: 4100 },
};

function makeStore() {
  return createInstanceSettingsStore(harness.handle);
}

/** One request that saves `change`, on an instance that records no private writes. */
async function requestSave(arrangement: Arrangement): Promise<Response> {
  const signedInAt = new Date(
    NOW.getTime() - (arrangement.signedInMinutesAgo ?? 1) * MINUTE_MS,
  );
  const registry = createProductOperationRegistry();
  const root = productRouter<RequestLogEnv>();
  root.app.onError(createErrorHandler(testLogger()));
  root.use(
    createAuditMiddleware({
      handle: harness.handle,
      registry,
      audit: { privateWrites: false },
    }),
  );
  const gated = productRouter<AuthzEnv>();
  gated.use(async (c, next) => {
    c.set("operatorIds", arrangement.operatorIds ?? new Set([OPERATOR]));
    c.set("session", {
      id: 31n,
      reviewerId: OPERATOR,
      createdAt: signedInAt,
      scope: AccessLevels.EXTERNAL_WRITE,
      channel: arrangement.channel ?? AuthChannels.COOKIE,
    } as AuthzEnv["Variables"]["session"]);
    stampAuditScope(c, { ownerUserId: OPERATOR });
    await next();
  });
  gated.action(
    { id: ProductActionIds.MARK_CHUNK_READ, ...OPEN_POLICY },
    "/session/chunks/:chunkId/read",
    async (c) => {
      const save: Mutable<OperatorSettingSave> = {
        change: arrangement.change,
        readRevision: arrangement.readRevision ?? 0n,
      };
      if (arrangement.removedEntryKey !== undefined) {
        save.removedEntryKey = arrangement.removedEntryKey;
      }
      const saved = await saveSettingForRequest(
        c,
        { store: makeStore(), now: () => NOW },
        save,
      );
      return c.json({ revision: String(saved.revision) });
    },
  );
  root.route("/api/repos/:repoId/pulls/:prNumber", gated);
  root.commit(registry);

  return root.app.request(SAVE_PATH, { method: "POST" });
}

async function readAuditRows(): Promise<Record<string, unknown>[]> {
  return harness.raw(
    `select outcome, actor_id::text as actor, target_type, target_id::text as target,
            metadata->>'setting' as setting, metadata->>'reason' as reason
       from audit_log order by id`,
  );
}

async function readAuditEntryKeys(): Promise<unknown[]> {
  const rows = await harness.raw(
    "select metadata->>'entry_key' as entry_key from audit_log order by id",
  );
  return rows.map((row) => row["entry_key"]);
}

describe("saveSettingForRequest", () => {
  it("records a save although the instance records no private writes", async () => {
    const res = await requestSave({ change: RAISE_CAP });

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ revision: "1" });
    expect(await readAuditRows()).toEqual([
      {
        outcome: "ok",
        actor: String(REVIEWER_ID),
        target_type: "instance_setting",
        target: null,
        setting: DAILY_CAP,
        reason: null,
      },
    ]);
  });

  it("records the entry a list save added", async () => {
    const res = await requestSave({ change: ADD_USER });

    expect(res.status).toBe(200);
    const entries = (await makeStore().read()).entries.get(ALLOWED_USERS);
    expect(await readAuditRows()).toEqual([
      {
        outcome: "ok",
        actor: String(REVIEWER_ID),
        target_type: "instance_setting_entry",
        target: String(entries?.[0]?.id),
        setting: ALLOWED_USERS,
        reason: null,
      },
    ]);
  });

  it("names what an added entry stands for, and a removed one stood for", async () => {
    await requestSave({ change: ADD_USER });
    const entries = (await makeStore().read()).entries.get(ALLOWED_USERS);
    const entryId = entries?.[0]?.id ?? 0n;

    const res = await requestSave({
      change: {
        kind: SettingChangeKinds.REMOVE_ENTRY,
        listKey: ALLOWED_USERS,
        entryId,
      },
      readRevision: 1n,
      removedEntryKey: "4100",
    });

    expect(res.status).toBe(200);
    expect(await readAuditEntryKeys()).toEqual(["4100", "4100"]);
  });

  it("records a save whose entry key the ledger could not hold", async () => {
    const res = await requestSave({
      change: { ...ADD_USER, entryKey: "acme.example" },
    });

    expect(res.status).toBe(200);
    expect(await readAuditEntryKeys()).toEqual([null]);
  });

  it("refuses a sign-in older than 15 minutes and stores nothing", async () => {
    const res = await requestSave({
      change: RAISE_CAP,
      signedInMinutesAgo: 16,
    });

    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({
      error: "saving a setting needs a sign-in from the last 15 minutes",
      code: "sign-in-too-old",
    });
    expect((await makeStore().read()).revision).toBe(0n);
    expect(await readAuditRows()).toMatchObject([
      { outcome: "denied", setting: DAILY_CAP, reason: "sign-in-too-old" },
    ]);
  });

  it("answers an API token as the browser-only operations do", async () => {
    const res = await requestSave({
      change: RAISE_CAP,
      channel: AuthChannels.BEARER,
    });

    expect(res.status).toBe(403);
    expect(await res.json()).toMatchObject({ code: "human-only" });
  });

  it("answers someone who is not an Operator as the Operator operations do", async () => {
    const res = await requestSave({
      change: RAISE_CAP,
      operatorIds: new Set(),
    });

    expect(res.status).toBe(403);
    expect(await res.json()).toMatchObject({ code: "operator-only" });
  });

  it("answers a stale save with a conflict", async () => {
    await requestSave({ change: RAISE_CAP });

    const res = await requestSave({ change: RAISE_CAP, readRevision: 0n });

    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({
      error: "setting changed since it was read",
      code: "setting-changed-since-read",
    });
  });

  it("answers an entry the list already holds with a conflict", async () => {
    await requestSave({ change: ADD_USER });

    const res = await requestSave({ change: ADD_USER, readRevision: 1n });

    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ code: "setting-entry-exists" });
  });

  it("answers an entry the list does not hold with a plain not-found", async () => {
    const res = await requestSave({
      change: {
        kind: SettingChangeKinds.REMOVE_ENTRY,
        listKey: ALLOWED_USERS,
        entryId: 9000n,
      },
    });

    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: "not found", code: "not-found" });
    expect(await readAuditRows()).toMatchObject([
      {
        outcome: "denied",
        target_type: "instance_setting_entry",
        target: "9000",
        setting: ALLOWED_USERS,
        reason: "not-found",
      },
    ]);
  });
});
