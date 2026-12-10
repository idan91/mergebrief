// A settings save as a request sees it: the wire answer for each refusal, and
// an audit row for every save whatever `audit.privateWrites` says. The suite
// mounts the save on a bare router under an operation the table already
// carries, so it can drive the rules without a route's own steps.
import {
  ProductActionIds,
  SETTINGS_PASSPHRASE_HEADER,
  encodeSettingsPassphrase,
} from "contract";
import {
  createInstanceSettingsStore,
  SettingChangeKinds,
  type InstanceSettingsStore,
  type SettingChange,
} from "persistence";
import {
  AccessLevels,
  SaveEffects,
  SettingsPassphraseLimits,
  type Mutable,
  type SaveEffect,
} from "types";
import { beforeEach, describe, expect, it } from "vitest";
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
import { refuseDisallowedSave, saveSettingForRequest } from "./index";
import { createSettingsPassphrase } from "./settings-passphrase";
import type { OperatorSettingSave, SaveSettingDeps } from "./types";

const harness = registerSharedPglite();

const NOW = new Date("2026-12-10T12:00:00.000Z");
const MINUTE_MS = 60_000;
const OPERATOR = brandReviewerId(BigInt(REVIEWER_ID));
const SAVE_PATH = "/api/repos/1/pulls/1/session/chunks/c1/read";
const DAILY_CAP = "daily-cap";
const ALLOWED_USERS = "allowed-users";
const PASSPHRASE = "correct horse battery";
const LOCK_SECONDS = SettingsPassphraseLimits.LOCK_MINUTES * 60;

interface Arrangement {
  readonly change: SettingChange;
  readonly effect?: SaveEffect;
  readonly readRevision?: bigint;
  readonly removedEntryKey?: string;
  readonly signedInMinutesAgo?: number;
  readonly channel?: AuthChannel;
  readonly operatorIds?: ReadonlySet<bigint>;
  /** Sets `SETTINGS_PASSPHRASE` on the instance. */
  readonly guarded?: boolean;
  /** The header value the request carries, as sent. */
  readonly passphraseHeader?: string;
  /** Runs the early refusal first, as a route that calls GitHub does. */
  readonly refusesEarly?: boolean;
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

const tryCounter = { tries: 0 };

/** The real store, counting the passphrase tries made through it. */
function makeCountingStore(): InstanceSettingsStore {
  const store = makeStore();
  return {
    ...store,
    tryPassphrase: (attempt) => {
      tryCounter.tries += 1;
      return store.tryPassphrase(attempt);
    },
  };
}

function offer(passphrase: string): string {
  return encodeSettingsPassphrase(passphrase);
}

function makeSaveDeps(arrangement: Arrangement): SaveSettingDeps {
  const deps = { store: makeCountingStore(), now: () => NOW };
  if (arrangement.guarded !== true) {
    return deps;
  }
  return { ...deps, passphrase: createSettingsPassphrase(PASSPHRASE) };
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
      const effect = arrangement.effect ?? SaveEffects.LOOSENING;
      const save: Mutable<OperatorSettingSave> = {
        change: arrangement.change,
        readRevision: arrangement.readRevision ?? 0n,
        effect,
      };
      if (arrangement.removedEntryKey !== undefined) {
        save.removedEntryKey = arrangement.removedEntryKey;
      }
      const deps = makeSaveDeps(arrangement);
      if (arrangement.refusesEarly === true) {
        await refuseDisallowedSave(c, deps, DAILY_CAP, effect);
      }
      const saved = await saveSettingForRequest(c, deps, save);
      return c.json({ revision: String(saved.revision) });
    },
  );
  root.route("/api/repos/:repoId/pulls/:prNumber", gated);
  root.commit(registry);

  const headers: Record<string, string> = {};
  if (arrangement.passphraseHeader !== undefined) {
    headers[SETTINGS_PASSPHRASE_HEADER] = arrangement.passphraseHeader;
  }
  return root.app.request(SAVE_PATH, { method: "POST", headers });
}

/** Sends the limit of wrong passphrases, which locks passphrase saves. */
async function lockPassphraseSaves(): Promise<void> {
  for (
    let index = 0;
    index < SettingsPassphraseLimits.MAX_WRONG_TRIES;
    index += 1
  ) {
    await requestSave({
      change: RAISE_CAP,
      guarded: true,
      passphraseHeader: offer("guess"),
    });
  }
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
  beforeEach(() => {
    tryCounter.tries = 0;
  });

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

  describe("on an instance with a host passphrase", () => {
    it("saves a loosening change that carries the passphrase", async () => {
      const res = await requestSave({
        change: RAISE_CAP,
        guarded: true,
        passphraseHeader: offer(PASSPHRASE),
      });

      expect(res.status).toBe(200);
      expect(await readAuditRows()).toMatchObject([
        { outcome: "ok", setting: DAILY_CAP, reason: null },
      ]);
    });

    it("asks a loosening change without it for the passphrase", async () => {
      const res = await requestSave({ change: RAISE_CAP, guarded: true });

      expect(res.status).toBe(403);
      expect(await res.json()).toEqual({
        error: "this change needs the host passphrase",
        code: "settings-passphrase-required",
      });
      expect((await makeStore().read()).revision).toBe(0n);
      expect(tryCounter.tries).toBe(0);
      expect(await readAuditRows()).toMatchObject([
        {
          outcome: "denied",
          setting: DAILY_CAP,
          reason: "settings-passphrase-required",
        },
      ]);
    });

    it("answers a header it cannot read as no passphrase", async () => {
      const res = await requestSave({
        change: RAISE_CAP,
        guarded: true,
        passphraseHeader: "not base64!",
      });

      expect(await res.json()).toMatchObject({
        code: "settings-passphrase-required",
      });
      expect(tryCounter.tries).toBe(0);
    });

    it("refuses a wrong passphrase and stores nothing", async () => {
      const res = await requestSave({
        change: RAISE_CAP,
        guarded: true,
        passphraseHeader: offer("guess"),
      });

      expect(res.status).toBe(403);
      expect(await res.json()).toMatchObject({
        code: "settings-passphrase-wrong",
      });
      expect((await makeStore().read()).revision).toBe(0n);
      expect(await readAuditRows()).toMatchObject([
        { outcome: "denied", reason: "settings-passphrase-wrong" },
      ]);
    });

    it("locks passphrase saves after the last wrong try, with a retry time", async () => {
      await lockPassphraseSaves();

      const res = await requestSave({
        change: RAISE_CAP,
        guarded: true,
        passphraseHeader: offer(PASSPHRASE),
      });

      expect(res.status).toBe(429);
      expect(res.headers.get("retry-after")).toBe(String(LOCK_SECONDS));
      expect(await res.json()).toMatchObject({
        code: "settings-passphrase-locked",
      });
      const rows = await readAuditRows();
      expect(rows.at(-1)).toMatchObject({
        outcome: "denied",
        reason: "settings-passphrase-locked",
      });
    });

    it("saves a tightening change with no passphrase while locked", async () => {
      await lockPassphraseSaves();

      const res = await requestSave({
        change: RAISE_CAP,
        effect: SaveEffects.TIGHTENING,
        guarded: true,
      });

      expect(res.status).toBe(200);
    });

    it("never counts a try from a sign-in older than 15 minutes", async () => {
      for (
        let index = 0;
        index < SettingsPassphraseLimits.MAX_WRONG_TRIES;
        index += 1
      ) {
        await requestSave({
          change: RAISE_CAP,
          guarded: true,
          signedInMinutesAgo: 16,
          passphraseHeader: offer("guess"),
        });
      }

      const res = await requestSave({
        change: RAISE_CAP,
        guarded: true,
        passphraseHeader: offer(PASSPHRASE),
      });

      expect(tryCounter.tries).toBe(1);
      expect(res.status).toBe(200);
    });

    it("tries the passphrase once when the route refused early", async () => {
      const res = await requestSave({
        change: RAISE_CAP,
        guarded: true,
        refusesEarly: true,
        passphraseHeader: offer(PASSPHRASE),
      });

      expect(res.status).toBe(200);
      expect(tryCounter.tries).toBe(1);
    });

    it("answers the early refusal of a wrong passphrase, one try", async () => {
      const res = await requestSave({
        change: RAISE_CAP,
        guarded: true,
        refusesEarly: true,
        passphraseHeader: offer("guess"),
      });

      expect(await res.json()).toMatchObject({
        code: "settings-passphrase-wrong",
      });
      expect(tryCounter.tries).toBe(1);
      expect(await readAuditRows()).toHaveLength(1);
    });
  });
});
