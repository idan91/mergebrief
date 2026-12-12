// The allowed lists over PGlite and the `github/testing` fake: what an
// Operator reads, who an add may store, and that a removal acts on the
// person's next check with no restart.
import {
  AllowedListBounds,
  ApiErrorCodes,
  SETTINGS_PASSPHRASE_HEADER,
  encodeSettingsPassphrase,
  type AllowedAccountCandidatesView,
  type AllowedEntryAddedResponse,
  type AllowedListsView,
} from "contract";
import { FakeFailures, makeFakeGitHub, type FakeGitHub } from "github/testing";
import {
  createInstanceSettingsReader,
  createInstanceSettingsStore,
  type KeyProvider,
} from "persistence";
import { AccessLevels, SettingsPassphraseLimits } from "types";
import { InstanceConfigKeys } from "types/instance-config";
import { beforeEach, describe, expect, it } from "vitest";
import { createApp, type ApiApp, type AppDeps } from "../src/index";
import { createSettingsAllowedAccess } from "../src/instance-settings/allowed-access";
import { createSettingsPassphrase } from "../src/instance-settings/settings-passphrase";
import { testLogger } from "./logging";
import {
  REVIEWER_ID,
  SAME_ORIGIN_HEADERS,
  SECRET,
  brandInstallationId,
  brandReviewerId,
  createKeyProvider,
} from "./fixtures";
import {
  buildFakeAuthDeps,
  buildFakeInstallationDeps,
  makeFakePullRequestInfo,
} from "./reviewer-github";
import { seedApiToken, seedSignIn } from "./sign-in";
import { registerSharedPglite } from "./shared-pglite";

const ROOT = "/api/instance-settings/allowed";
const OPERATOR_IDS: ReadonlySet<bigint> = new Set([BigInt(REVIEWER_ID)]);
const CARA = {
  id: 4100n,
  login: "cara",
  name: "Cara Diaz",
  avatarUrl: "https://avatars.example.test/u/4100",
};
const ACME = { id: 9001n, login: "acme" };
const PR_URL = "https://github.com/o/r/pull/7";
const SIXTEEN_MINUTES_MS = 16 * 60_000;
const PASSPHRASE = "correct horse battery";

interface Send {
  readonly method?: "GET" | "POST" | "DELETE";
  readonly cookie: string;
  readonly body?: unknown;
  /** The host passphrase the request carries, encoded as the page sends it. */
  readonly passphrase?: string;
}

describe("the allowed lists", () => {
  const harness = registerSharedPglite();
  let kp: KeyProvider;
  let fake: FakeGitHub;

  beforeEach(() => {
    kp = createKeyProvider();
    fake = makeFakeGitHub();
    fake.addPerson(CARA);
    fake.addInstallation(
      {
        installationId: brandInstallationId(31n),
        accountLogin: ACME.login,
        accountId: ACME.id,
      },
      new Map(),
    );
  });

  function makeStore() {
    return createInstanceSettingsStore(harness.handle);
  }

  function buildApp(overrides: Partial<AppDeps> = {}): ApiApp {
    return createApp({
      logger: testLogger(),
      handle: harness.handle,
      webhookSecret: SECRET,
      auth: buildFakeAuthDeps(kp, fake),
      operatorIds: OPERATOR_IDS,
      allowedAccess: createSettingsAllowedAccess(
        createInstanceSettingsReader(makeStore()),
      ),
      ...buildFakeInstallationDeps(fake),
      ...overrides,
    });
  }

  async function signInOperator(): Promise<string> {
    const { cookie } = await seedSignIn(harness.handle, kp);
    return cookie;
  }

  async function signInCara(): Promise<string> {
    const { cookie } = await seedSignIn(harness.handle, kp, {
      reviewer: { id: brandReviewerId(CARA.id), login: CARA.login },
    });
    return cookie;
  }

  function send(app: ApiApp, path: string, options: Send) {
    const headers: Record<string, string> = {
      ...SAME_ORIGIN_HEADERS,
      Cookie: `__Host-mergebrief_session=${options.cookie}`,
    };
    if (options.passphrase !== undefined) {
      headers[SETTINGS_PASSPHRASE_HEADER] = encodeSettingsPassphrase(
        options.passphrase,
      );
    }
    const init: RequestInit = { method: options.method ?? "GET", headers };
    if (options.body !== undefined) {
      headers["content-type"] = "application/json";
      init.body = JSON.stringify(options.body);
    }
    return app.request(`${ROOT}${path}`, init);
  }

  async function readLists(app: ApiApp, cookie: string) {
    const res = await send(app, "", { cookie });
    expect(res.status).toBe(200);
    return (await res.json()) as AllowedListsView;
  }

  function addCara(app: ApiApp, cookie: string, readRevision = "0") {
    return send(app, "/users", {
      method: "POST",
      cookie,
      body: { login: CARA.login, githubId: String(CARA.id), readRevision },
    });
  }

  function addAcme(app: ApiApp, cookie: string, githubId = String(ACME.id)) {
    return send(app, "/accounts", {
      method: "POST",
      cookie,
      body: { githubId, readRevision: "0" },
    });
  }

  async function readAdded(res: Response) {
    expect(res.status).toBe(201);
    return (await res.json()) as AllowedEntryAddedResponse;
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
              metadata->>'entry_key' as entry_key, metadata->>'reason' as reason
         from audit_log
        where operation like '%allowed%'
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

      const res = await buildApp().request(ROOT, {
        headers: { Authorization: `Bearer ${token}` },
      });

      expect(res.status).toBe(403);
      expect(await readCode(res)).toBe(ApiErrorCodes.HUMAN_ONLY);
    });

    it("refuses a signed-in person who is no Operator", async () => {
      const app = buildApp();
      const cookie = await signInCara();

      const read = await send(app, "", { cookie });
      const add = await addCara(app, cookie);

      expect(read.status).toBe(403);
      expect(await readCode(read)).toBe(ApiErrorCodes.OPERATOR_ONLY);
      expect(add.status).toBe(403);
      expect(await readCode(add)).toBe(ApiErrorCodes.OPERATOR_ONLY);
    });

    it("refuses a save on a sign-in older than 15 minutes", async () => {
      const cookie = await signInOperator();
      const fresh = buildApp();
      const added = await readAdded(await addCara(fresh, cookie));
      const later = buildApp({
        now: () => new Date(Date.now() + SIXTEEN_MINUTES_MS),
      });

      const add = await addAcme(later, cookie);
      const remove = await send(
        later,
        `/users/${added.entry.id}?readRevision=${added.revision}`,
        { method: "DELETE", cookie },
      );

      expect(add.status).toBe(403);
      expect(await readCode(add)).toBe(ApiErrorCodes.SIGN_IN_TOO_OLD);
      expect(remove.status).toBe(403);
      expect(await readCode(remove)).toBe(ApiErrorCodes.SIGN_IN_TOO_OLD);
      expect(fake.listCalls("listAppInstallationAccounts")).toEqual([]);
      const lists = await readLists(later, cookie);
      expect(lists.users).toHaveLength(1);
      expect(lists.accounts).toEqual([]);
    });
  });

  describe("reading", () => {
    it("answers both lists and the revision, uncached", async () => {
      await makeStore().seedLists([
        {
          listKey: InstanceConfigKeys.ALLOWED_USERS,
          entries: [{ entryKey: "4200", value: null }],
        },
        { listKey: InstanceConfigKeys.ALLOWED_ACCOUNTS, entries: [] },
      ]);
      const cookie = await signInOperator();

      const res = await send(buildApp(), "", { cookie });

      expect(res.status).toBe(200);
      expect(res.headers.get("cache-control")).toBe("no-store");
      const view = (await res.json()) as AllowedListsView;
      expect(view.revision).toBe("1");
      expect(view.accounts).toEqual([]);
      expect(view.users).toEqual([
        { id: expect.stringMatching(/^\d+$/), githubId: "4200" },
      ]);
    });

    it("finds a person by login whatever its case", async () => {
      const cookie = await signInOperator();

      const res = await send(buildApp(), "/users/lookup?login=CARA", {
        cookie,
      });

      expect(res.status).toBe(200);
      expect(res.headers.get("cache-control")).toBe("no-store");
      expect(await res.json()).toEqual({
        githubId: "4100",
        login: "cara",
        name: "Cara Diaz",
        avatarUrl: CARA.avatarUrl,
      });
    });

    it("answers 404 for a login that is nobody's", async () => {
      const cookie = await signInOperator();

      const res = await send(buildApp(), "/users/lookup?login=nobody", {
        cookie,
      });

      expect(res.status).toBe(404);
    });

    it("answers 400 for a login GitHub could not hold", async () => {
      const cookie = await signInOperator();
      const app = buildApp();

      const spaced = await send(app, "/users/lookup?login=a%20b", { cookie });
      const missing = await send(app, "/users/lookup", { cookie });

      expect(spaced.status).toBe(400);
      expect(missing.status).toBe(400);
      expect(fake.listCalls("fetchPersonByLogin")).toEqual([]);
    });

    it("answers 502 when GitHub cannot answer the lookup", async () => {
      fake.failOn("fetchPersonByLogin", FakeFailures.SERVER_ERROR);
      const cookie = await signInOperator();

      const res = await send(buildApp(), "/users/lookup?login=cara", {
        cookie,
      });

      expect(res.status).toBe(502);
    });

    it("lists the accounts the App is installed on", async () => {
      const cookie = await signInOperator();

      const res = await send(buildApp(), "/accounts/candidates", { cookie });

      expect(res.status).toBe(200);
      const view = (await res.json()) as AllowedAccountCandidatesView;
      expect(view.accounts).toEqual([{ githubId: "9001", login: "acme" }]);
    });

    it("answers 502 when the App cannot list its installations", async () => {
      fake.failOn("listAppInstallationAccounts", FakeFailures.SERVER_ERROR);
      const cookie = await signInOperator();

      const res = await send(buildApp(), "/accounts/candidates", { cookie });

      expect(res.status).toBe(502);
      expect(await readCode(res)).toBe(ApiErrorCodes.GITHUB_UNAVAILABLE);
    });
  });

  describe("adding a person", () => {
    it("stores the id GitHub names for the login and records the save", async () => {
      const app = buildApp();
      const cookie = await signInOperator();

      const res = await addCara(app, cookie);

      const added = await readAdded(res);
      expect(res.headers.get("cache-control")).toBe("no-store");
      expect(added).toEqual({
        revision: "1",
        entry: { id: added.entry.id, githubId: "4100", login: "cara" },
      });
      const lists = await readLists(app, cookie);
      expect(lists.revision).toBe("1");
      expect(lists.users).toEqual([added.entry]);
      expect(await readAuditRows()).toEqual([
        {
          operation: "add-allowed-person",
          outcome: "ok",
          setting: InstanceConfigKeys.ALLOWED_USERS,
          entry_key: "4100",
          reason: null,
        },
      ]);
    });

    it("answers 409 for a person the list already holds", async () => {
      const app = buildApp();
      const cookie = await signInOperator();
      const first = await readAdded(await addCara(app, cookie));

      const again = await addCara(app, cookie, first.revision);

      expect(again.status).toBe(409);
      expect(await readCode(again)).toBe(ApiErrorCodes.SETTING_ENTRY_EXISTS);
    });

    it("answers 409 when the list changed after the Operator read it", async () => {
      const app = buildApp();
      const cookie = await signInOperator();
      await makeStore().seedLists([
        {
          listKey: InstanceConfigKeys.ALLOWED_USERS,
          entries: [{ entryKey: "4200", value: null }],
        },
      ]);

      const res = await addCara(app, cookie, "0");

      expect(res.status).toBe(409);
      expect(await readCode(res)).toBe(
        ApiErrorCodes.SETTING_CHANGED_SINCE_READ,
      );
      expect((await readLists(app, cookie)).users).toHaveLength(1);
    });

    it("stores nothing when the login now names another account", async () => {
      const app = buildApp();
      const cookie = await signInOperator();

      const res = await send(app, "/users", {
        method: "POST",
        cookie,
        body: { login: CARA.login, githubId: "4199", readRevision: "0" },
      });

      expect(res.status).toBe(404);
      expect((await readLists(app, cookie)).users).toEqual([]);
    });

    it("answers 409 for a list that is full, before asking GitHub", async () => {
      const entries = Array.from(
        { length: AllowedListBounds.MAX_ENTRIES },
        (_, index) => ({ entryKey: String(700_000 + index), value: null }),
      );
      await makeStore().seedLists([
        { listKey: InstanceConfigKeys.ALLOWED_USERS, entries },
      ]);
      const cookie = await signInOperator();

      const res = await addCara(buildApp(), cookie, "1");

      expect(res.status).toBe(409);
      expect(await readCode(res)).toBe(ApiErrorCodes.SETTING_LIST_FULL);
      expect(fake.listCalls("fetchPersonByLogin")).toEqual([]);
    });

    it("answers 400 for a body with a field it does not know", async () => {
      const app = buildApp();
      const cookie = await signInOperator();

      const res = await send(app, "/users", {
        method: "POST",
        cookie,
        body: {
          login: CARA.login,
          githubId: "4100",
          readRevision: "0",
          role: "operator",
        },
      });

      expect(res.status).toBe(400);
      expect((await readLists(app, cookie)).users).toEqual([]);
    });

    it("stores nothing when GitHub cannot answer", async () => {
      fake.failOn("fetchPersonByLogin", FakeFailures.SERVER_ERROR);
      const app = buildApp();
      const cookie = await signInOperator();

      const res = await addCara(app, cookie);

      expect(res.status).toBe(502);
      expect((await readLists(app, cookie)).users).toEqual([]);
    });
  });

  describe("adding an account", () => {
    it("stores an account the App is installed on", async () => {
      const app = buildApp();
      const cookie = await signInOperator();

      const added = await readAdded(await addAcme(app, cookie));

      expect(added.entry).toEqual({
        id: added.entry.id,
        githubId: "9001",
        login: "acme",
      });
      const lists = await readLists(app, cookie);
      expect(lists.accounts).toEqual([added.entry]);
      expect(lists.users).toEqual([]);
    });

    it("answers 404 for an account the App is not installed on", async () => {
      const app = buildApp();
      const cookie = await signInOperator();

      const res = await addAcme(app, cookie, "9002");

      expect(res.status).toBe(404);
      expect((await readLists(app, cookie)).accounts).toEqual([]);
    });
  });

  describe("removing an entry", () => {
    it("takes the entry out and records whose id it held", async () => {
      const app = buildApp();
      const cookie = await signInOperator();
      const added = await readAdded(await addCara(app, cookie));

      const res = await send(
        app,
        `/users/${added.entry.id}?readRevision=${added.revision}`,
        { method: "DELETE", cookie },
      );

      expect(res.status).toBe(200);
      expect(res.headers.get("cache-control")).toBe("no-store");
      expect(await res.json()).toEqual({ revision: "2" });
      expect((await readLists(app, cookie)).users).toEqual([]);
      expect((await readAuditRows())[1]).toEqual({
        operation: "remove-allowed-person",
        outcome: "ok",
        setting: InstanceConfigKeys.ALLOWED_USERS,
        entry_key: "4100",
        reason: null,
      });
    });

    it("answers 404 for an entry the list does not hold", async () => {
      const app = buildApp();
      const cookie = await signInOperator();
      const added = await readAdded(await addCara(app, cookie));
      const query = `?readRevision=${added.revision}`;

      const otherList = await send(app, `/accounts/${added.entry.id}${query}`, {
        method: "DELETE",
        cookie,
      });
      const unknown = await send(app, `/users/999999${query}`, {
        method: "DELETE",
        cookie,
      });
      const malformed = await send(app, `/users/abc${query}`, {
        method: "DELETE",
        cookie,
      });

      expect(otherList.status).toBe(404);
      expect(unknown.status).toBe(404);
      expect(malformed.status).toBe(404);
      expect((await readLists(app, cookie)).users).toHaveLength(1);
    });

    it("answers 400 without the revision the Operator read", async () => {
      const app = buildApp();
      const cookie = await signInOperator();
      const added = await readAdded(await addCara(app, cookie));

      const res = await send(app, `/users/${added.entry.id}`, {
        method: "DELETE",
        cookie,
      });

      expect(res.status).toBe(400);
      expect((await readLists(app, cookie)).users).toHaveLength(1);
    });

    it("answers 409 when the list changed after the Operator read it", async () => {
      const app = buildApp();
      const cookie = await signInOperator();
      const added = await readAdded(await addCara(app, cookie));

      const res = await send(app, `/users/${added.entry.id}?readRevision=0`, {
        method: "DELETE",
        cookie,
      });

      expect(res.status).toBe(409);
      expect(await readCode(res)).toBe(
        ApiErrorCodes.SETTING_CHANGED_SINCE_READ,
      );
    });
  });

  describe("a person the Operator adds and then removes", () => {
    function paste(app: ApiApp, cookie: string) {
      return app.request("/api/generate", {
        method: "POST",
        body: JSON.stringify({ url: PR_URL }),
        headers: {
          ...SAME_ORIGIN_HEADERS,
          "content-type": "application/json",
          Cookie: `__Host-mergebrief_session=${cookie}`,
        },
      });
    }

    it("may paste once added and is refused once removed, no restart", async () => {
      fake.addPullRequest(
        { owner: "o", repo: "r", prNumber: 7 },
        {
          info: {
            ...makeFakePullRequestInfo({ repoId: 424242 }),
            repoFullName: "o/r",
            htmlUrl: PR_URL,
          },
        },
      );
      const app = buildApp();
      const operator = await signInOperator();
      const cara = await signInCara();

      const before = await paste(app, cara);
      const added = await readAdded(await addCara(app, operator));
      const listed = await paste(app, cara);
      await send(
        app,
        `/users/${added.entry.id}?readRevision=${added.revision}`,
        { method: "DELETE", cookie: operator },
      );
      const removed = await paste(app, cara);

      expect(before.status).toBe(403);
      expect(listed.status).toBe(202);
      expect(removed.status).toBe(403);
      expect(await readCode(removed)).toBe(ApiErrorCodes.ACCOUNT_NOT_ALLOWED);
    });
  });

  describe("on an instance with a host passphrase", () => {
    function buildGuardedApp(overrides: Partial<AppDeps> = {}): ApiApp {
      return buildApp({
        settingsPassphrase: createSettingsPassphrase(PASSPHRASE),
        ...overrides,
      });
    }

    function addCaraWith(app: ApiApp, cookie: string, passphrase?: string) {
      const body = {
        login: CARA.login,
        githubId: String(CARA.id),
        readRevision: "0",
      };
      const options: Send =
        passphrase === undefined
          ? { method: "POST", cookie, body }
          : { method: "POST", cookie, body, passphrase };
      return send(app, "/users", options);
    }

    async function lockPassphraseSaves(app: ApiApp, cookie: string) {
      for (
        let index = 0;
        index < SettingsPassphraseLimits.MAX_WRONG_TRIES;
        index += 1
      ) {
        await addCaraWith(app, cookie, "guess");
      }
    }

    it("adds a person when the save carries the passphrase", async () => {
      const app = buildGuardedApp();
      const cookie = await signInOperator();

      const added = await readAdded(await addCaraWith(app, cookie, PASSPHRASE));

      expect(added.entry.githubId).toBe("4100");
    });

    it("asks GitHub nothing for an add with a wrong passphrase", async () => {
      const app = buildGuardedApp();
      const cookie = await signInOperator();

      const res = await addCaraWith(app, cookie, "guess");

      expect(res.status).toBe(403);
      expect(await readCode(res)).toBe(ApiErrorCodes.SETTINGS_PASSPHRASE_WRONG);
      expect(fake.listCalls("fetchPersonByLogin")).toEqual([]);
      expect(await readAuditRows()).toEqual([
        {
          operation: "add-allowed-person",
          outcome: "denied",
          setting: InstanceConfigKeys.ALLOWED_USERS,
          entry_key: null,
          reason: ApiErrorCodes.SETTINGS_PASSPHRASE_WRONG,
        },
      ]);
    });

    it("asks an account add without the passphrase for it", async () => {
      const app = buildGuardedApp();
      const cookie = await signInOperator();

      const res = await addAcme(app, cookie);

      expect(res.status).toBe(403);
      expect(await readCode(res)).toBe(
        ApiErrorCodes.SETTINGS_PASSPHRASE_REQUIRED,
      );
      expect(fake.listCalls("listAppInstallationAccounts")).toEqual([]);
    });

    it("removes a person with no passphrase while passphrase saves are locked", async () => {
      const app = buildGuardedApp();
      const cookie = await signInOperator();
      const added = await readAdded(await addCaraWith(app, cookie, PASSPHRASE));
      await lockPassphraseSaves(app, cookie);

      const locked = await send(app, "/accounts", {
        method: "POST",
        cookie,
        body: { githubId: String(ACME.id), readRevision: added.revision },
        passphrase: PASSPHRASE,
      });
      const removed = await send(
        app,
        `/users/${added.entry.id}?readRevision=${added.revision}`,
        { method: "DELETE", cookie },
      );

      expect(locked.status).toBe(429);
      expect(await readCode(locked)).toBe(
        ApiErrorCodes.SETTINGS_PASSPHRASE_LOCKED,
      );
      expect(removed.status).toBe(200);
      expect((await readLists(app, cookie)).users).toEqual([]);
    });

    it("looks a person and the accounts up with no passphrase", async () => {
      const app = buildGuardedApp();
      const cookie = await signInOperator();

      const person = await send(app, `/users/lookup?login=${CARA.login}`, {
        cookie,
      });
      const candidates = await send(app, "/accounts/candidates", { cookie });

      expect(person.status).toBe(200);
      expect(candidates.status).toBe(200);
    });

    it("counts no try from a sign-in older than 15 minutes", async () => {
      const cookie = await signInOperator();
      const later = buildGuardedApp({
        now: () => new Date(Date.now() + SIXTEEN_MINUTES_MS),
      });
      await lockPassphraseSaves(later, cookie);

      const res = await addCaraWith(buildGuardedApp(), cookie, PASSPHRASE);

      expect(res.status).toBe(201);
    });
  });
});
