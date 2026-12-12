// The stored model list over PGlite: the page an Operator picks a model
// from, the ranking of typed text, and Refresh, which only queues the
// worker's check of the key in use.
import {
  ApiErrorCodes,
  ProviderModelsBounds,
  type ProviderModelsView,
} from "contract";
import { makeFakeGitHub } from "github/testing";
import {
  createProviderModelStore,
  type KeyProvider,
  type ProviderModelInput,
} from "persistence";
import { seedConnection, type SeedConnectionInput } from "persistence/testing";
import {
  AccessLevels,
  ConnectionStates,
  ConnectionTypes,
  ModelLifecycles,
  QueueTasks,
  type ConnectionType,
} from "types";
import { beforeEach, describe, expect, it } from "vitest";
import { createApp, type ApiApp, type AppDeps } from "../src/index";
import { createSettingsPassphrase } from "../src/instance-settings/settings-passphrase";
import { testLogger } from "./logging";
import {
  KEY_REF,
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

const ROOT = "/api/instance-settings/models";
const OPERATOR_IDS: ReadonlySet<bigint> = new Set([BigInt(REVIEWER_ID)]);
const CARA = { id: 4100n, login: "cara" };
const LIVE_SECRET = "sk-ant-test-0123456789abcdefWXYZ";
const RELEASED_AT = new Date("2026-02-03T00:00:00.000Z");
const RETIRES_AT = new Date("2027-01-15T00:00:00.000Z");
const ONE_MINUTE_MS = 60 * 1000;
const SIXTEEN_MINUTES_MS = 16 * 60 * 1000;
const NOW = new Date("2026-12-10T12:00:00.000Z");

const CLAUDE: readonly ProviderModelInput[] = [
  {
    id: "claude-opus-5-5",
    displayName: "Claude Opus 5.5",
    releasedAt: RELEASED_AT,
    line: "opus",
    lifecycle: ModelLifecycles.ACTIVE,
    rank: 0,
    isLead: true,
  },
  {
    id: "claude-opus-5",
    displayName: "Claude Opus 5",
    lifecycle: ModelLifecycles.DEPRECATED,
    retiresAt: RETIRES_AT,
    line: "opus",
    rank: 1,
    isLead: false,
  },
  {
    id: "claude-sonnet-5-5",
    displayName: "Claude Sonnet 5.5",
    line: "sonnet",
    lifecycle: ModelLifecycles.ACTIVE,
    rank: 2,
    isLead: true,
  },
  { id: "claude-haiku-5-5", rank: 3, isLead: false },
];

describe("a provider's stored models", () => {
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
      now: () => NOW,
      ...buildFakeInstallationDeps(fake),
      ...overrides,
    });
  }

  function store(
    models: readonly ProviderModelInput[],
    provider: ConnectionType = ConnectionTypes.ANTHROPIC,
  ): Promise<number> {
    return createProviderModelStore(harness.handle).replace(provider, models);
  }

  function seedKey(overrides: Partial<SeedConnectionInput> = {}) {
    return seedConnection(harness.handle, {
      type: ConnectionTypes.ANTHROPIC,
      state: ConnectionStates.ACTIVE,
      secret: LIVE_SECRET,
      keyProvider: kp,
      keyRef: KEY_REF,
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

  function withCookie(cookie: string): Record<string, string> {
    return {
      ...SAME_ORIGIN_HEADERS,
      Cookie: `__Host-mergebrief_session=${cookie}`,
    };
  }

  function read(app: ApiApp, cookie: string, path: string) {
    return app.request(`${ROOT}/${path}`, { headers: withCookie(cookie) });
  }

  async function readView(path: string): Promise<ProviderModelsView> {
    const res = await read(buildApp(), await signInOperator(), path);
    expect(res.status).toBe(200);
    return (await res.json()) as ProviderModelsView;
  }

  async function readIds(path: string): Promise<string[]> {
    const view = await readView(path);
    return view.items.map((item) => item.id);
  }

  function refresh(app: ApiApp, cookie: string, provider = "anthropic") {
    return app.request(`${ROOT}/${provider}/refresh`, {
      method: "POST",
      headers: withCookie(cookie),
    });
  }

  async function readCode(res: Response): Promise<unknown> {
    const body: unknown = await res.json();
    if (typeof body !== "object" || body === null) {
      return undefined;
    }
    return "code" in body ? body.code : undefined;
  }

  function readCheckJobs(): Promise<Record<string, unknown>[]> {
    return harness.raw(
      `select payload, key from graphile_worker.jobs
        where task_identifier = '${QueueTasks.CHECK_CONNECTION}'`,
    );
  }

  function readAuditRows(): Promise<Record<string, unknown>[]> {
    return harness.raw(
      `select operation, outcome, target_type,
              metadata->>'setting' as setting,
              metadata->>'entry_key' as entry_key,
              metadata->>'reason' as reason
         from audit_log
        where operation = 'refresh-provider-models'
        order by id`,
    );
  }

  describe("the list as it opens", () => {
    it("answers no list for a provider nothing was stored for", async () => {
      const view = await readView("anthropic");

      expect(view).toEqual({
        provider: ConnectionTypes.ANTHROPIC,
        refreshedAt: null,
        hasList: false,
        total: 0,
        items: [],
        nextOffset: null,
      });
    });

    it("opens on the lead group, then the rest, each in the provider's order", async () => {
      await store(CLAUDE);

      const view = await readView("anthropic");

      expect(view.items.map((item) => [item.id, item.isLead])).toEqual([
        ["claude-opus-5-5", true],
        ["claude-sonnet-5-5", true],
        ["claude-opus-5", false],
        ["claude-haiku-5-5", false],
      ]);
      expect(view.hasList).toBe(true);
      expect(view.total).toBe(CLAUDE.length);
    });

    it("answers what the provider said of a model and nothing else", async () => {
      await store(CLAUDE);

      const view = await readView("anthropic");

      expect(view.items[0]).toEqual({
        id: "claude-opus-5-5",
        displayName: "Claude Opus 5.5",
        releasedAt: RELEASED_AT.toISOString(),
        lifecycle: ModelLifecycles.ACTIVE,
        isLead: true,
      });
      expect(view.items[2]).toEqual({
        id: "claude-opus-5",
        displayName: "Claude Opus 5",
        retiresAt: RETIRES_AT.toISOString(),
        lifecycle: ModelLifecycles.DEPRECATED,
        isLead: false,
      });
      expect(view.items[3]).toEqual({ id: "claude-haiku-5-5", isLead: false });
    });

    it("says when the list was last read from the provider", async () => {
      await store(CLAUDE);

      const view = await readView("anthropic");

      expect(view.refreshedAt).toMatch(/^\d{4}-\d{2}-\d{2}T[\d:.]+Z$/);
    });

    it("answers only the provider the path names", async () => {
      await store(CLAUDE);
      await store([{ id: "gpt-5", rank: 0, isLead: false }], "openai");

      expect(await readIds("openai")).toEqual(["gpt-5"]);
    });

    it("tells the browser not to store the answer", async () => {
      const res = await read(buildApp(), await signInOperator(), "anthropic");

      expect(res.headers.get("cache-control")).toBe("no-store");
    });
  });

  describe("a page of the list", () => {
    function storeMany(count: number): Promise<number> {
      const models = Array.from({ length: count }, (_, index) => ({
        id: `model-${String(index).padStart(2, "0")}`,
        rank: index,
        isLead: false,
      }));
      return store(models);
    }

    it("holds ten models when the request names no size", async () => {
      await storeMany(12);

      const view = await readView("anthropic");

      expect(view.items).toHaveLength(ProviderModelsBounds.LIMIT_DEFAULT);
      expect(view.total).toBe(12);
      expect(view.nextOffset).toBe(10);
    });

    it("starts where the last one ended and ends the list with no next page", async () => {
      await storeMany(12);

      const view = await readView("anthropic?offset=10");

      expect(view.items.map((item) => item.id)).toEqual([
        "model-10",
        "model-11",
      ]);
      expect(view.nextOffset).toBeNull();
    });

    it("holds as many models as the request asks for", async () => {
      await storeMany(12);

      const view = await readView("anthropic?offset=2&limit=3");

      expect(view.items.map((item) => item.id)).toEqual([
        "model-02",
        "model-03",
        "model-04",
      ]);
      expect(view.nextOffset).toBe(5);
    });

    it("is empty past the end of the list", async () => {
      await storeMany(3);

      const view = await readView("anthropic?offset=30");

      expect(view.items).toEqual([]);
      expect(view.total).toBe(3);
      expect(view.nextOffset).toBeNull();
    });

    it("has no next page when it ends exactly on the last model", async () => {
      await storeMany(4);

      const view = await readView("anthropic?limit=4");

      expect(view.nextOffset).toBeNull();
    });
  });

  describe("typed text", () => {
    it("answers the matches best first, with no lead group", async () => {
      await store(CLAUDE);

      const view = await readView("anthropic?q=opus");

      expect(view.items.map((item) => [item.id, item.isLead])).toEqual([
        ["claude-opus-5-5", false],
        ["claude-opus-5", false],
      ]);
      expect(view.total).toBe(2);
      expect(view.hasList).toBe(true);
    });

    it("finds an id whatever its separators and the order of its words", async () => {
      await store(CLAUDE);

      expect(await readIds("anthropic?q=opus55")).toEqual(["claude-opus-5-5"]);
      expect(await readIds("anthropic?q=sonnet%20claude")).toEqual([
        "claude-sonnet-5-5",
      ]);
    });

    it("finds a model through a typo, after the strict matches", async () => {
      await store([
        { id: "sonet-preview", rank: 0, isLead: false },
        { id: "claude-sonnet-5-5", rank: 1, isLead: false },
      ]);

      expect(await readIds("anthropic?q=sonnet")).toEqual([
        "claude-sonnet-5-5",
        "sonet-preview",
      ]);
    });

    it("says a list exists when nothing in it matches", async () => {
      await store(CLAUDE);

      const view = await readView("anthropic?q=gemini");

      expect(view.items).toEqual([]);
      expect(view.total).toBe(0);
      expect(view.hasList).toBe(true);
    });

    it("pages the matches like the list", async () => {
      await store(CLAUDE);

      const view = await readView("anthropic?q=claude&limit=1&offset=1");

      expect(view.items).toHaveLength(1);
      expect(view.total).toBe(CLAUDE.length);
      expect(view.nextOffset).toBe(2);
    });

    it("means the list as it opens when it is blank", async () => {
      await store(CLAUDE);

      expect(await readView("anthropic?q=%20%20")).toEqual(
        await readView("anthropic"),
      );
    });
  });

  describe("a request the read refuses", () => {
    it("answers 404 for a provider the instance holds no key for", async () => {
      const res = await read(buildApp(), await signInOperator(), "cursor");

      expect(res.status).toBe(404);
    });

    it.each([
      ["a size of none", "limit=0"],
      ["a size over the most a page holds", "limit=51"],
      ["a size that is no number", "limit=ten"],
      ["a start before the list", "offset=-1"],
      ["a start that is no whole number", "offset=1.5"],
      ["text over the longest it takes", `q=${"a".repeat(101)}`],
    ])("answers 400 for %s", async (_name, query) => {
      const res = await read(
        buildApp(),
        await signInOperator(),
        `anthropic?${query}`,
      );

      expect(res.status).toBe(400);
      expect(await readCode(res)).toBe(ApiErrorCodes.INVALID_REQUEST);
    });

    it("takes text exactly as long as the longest", async () => {
      const text = "a".repeat(ProviderModelsBounds.TEXT_MAX_LENGTH);

      const view = await readView(`anthropic?q=${text}`);

      expect(view.items).toEqual([]);
    });
  });

  describe("who may read", () => {
    it("answers 401 without a session", async () => {
      const res = await buildApp().request(`${ROOT}/anthropic`);

      expect(res.status).toBe(401);
    });

    it("refuses an Operator's API token with 403 human-only", async () => {
      const token = await seedApiToken(
        harness.handle,
        kp,
        AccessLevels.EXTERNAL_WRITE,
      );

      const res = await buildApp().request(`${ROOT}/anthropic`, {
        headers: { Authorization: `Bearer ${token}` },
      });

      expect(res.status).toBe(403);
      expect(await readCode(res)).toBe(ApiErrorCodes.HUMAN_ONLY);
    });

    it("refuses a signed-in person who is no Operator", async () => {
      await store(CLAUDE);

      const res = await read(buildApp(), await signInCara(), "anthropic");
      const body = await res.text();

      expect(res.status).toBe(403);
      expect(body).toContain(ApiErrorCodes.OPERATOR_ONLY);
      expect(body).not.toContain("claude-opus");
    });

    it("asks an Operator for no fresh sign-in and no passphrase", async () => {
      await store(CLAUDE);
      const cookie = await signInOperator();
      const later = buildApp({
        now: () => new Date(Date.now() + SIXTEEN_MINUTES_MS),
        settingsPassphrase: createSettingsPassphrase("correct horse battery"),
      });

      const res = await read(later, cookie, "anthropic");

      expect(res.status).toBe(200);
    });
  });

  describe("Refresh", () => {
    it("queues the check of the key in use and answers 202 with no body", async () => {
      const live = await seedKey();

      const res = await refresh(buildApp(), await signInOperator());

      expect(res.status).toBe(202);
      expect(await res.text()).toBe("");
      expect(res.headers.get("cache-control")).toBe("no-store");
      expect(await readCheckJobs()).toEqual([
        {
          payload: { connection_id: live.id },
          key: `${QueueTasks.CHECK_CONNECTION}:recheck:anthropic`,
        },
      ]);
    });

    it("queues the check of a failing key too", async () => {
      await seedKey({ state: ConnectionStates.FAILING });

      const res = await refresh(buildApp(), await signInOperator());

      expect(res.status).toBe(202);
      expect(await readCheckJobs()).toHaveLength(1);
    });

    it("refuses a second press while the first one's check waits", async () => {
      await seedKey();
      const cookie = await signInOperator();

      await refresh(buildApp(), cookie);
      const second = await refresh(buildApp(), cookie);

      expect(second.status).toBe(429);
      expect(second.headers.get("retry-after")).toBe("60");
      expect(await readCode(second)).toBe(ApiErrorCodes.MODEL_REFRESH_TOO_SOON);
      expect(await readCheckJobs()).toHaveLength(1);
    });

    it("refuses a provider with no key in use and queues nothing", async () => {
      await seedKey({ state: ConnectionStates.PENDING });

      const res = await refresh(buildApp(), await signInOperator());

      expect(res.status).toBe(409);
      expect(await readCode(res)).toBe(ApiErrorCodes.PROVIDER_NOT_CONNECTED);
      expect(await readCheckJobs()).toEqual([]);
    });

    it("refuses a second run inside a minute and says how long to wait", async () => {
      const checkedAt = new Date(NOW.getTime() - 20_000);
      await seedKey({ lastCheckAt: checkedAt });

      const res = await refresh(buildApp(), await signInOperator());

      expect(res.status).toBe(429);
      expect(res.headers.get("retry-after")).toBe("40");
      expect(res.headers.get("cache-control")).toBe("no-store");
      expect(await readCode(res)).toBe(ApiErrorCodes.MODEL_REFRESH_TOO_SOON);
      expect(await readCheckJobs()).toEqual([]);
    });

    it("runs again once the minute is over", async () => {
      const checkedAt = new Date(NOW.getTime() - ONE_MINUTE_MS);
      await seedKey({ lastCheckAt: checkedAt });

      const res = await refresh(buildApp(), await signInOperator());

      expect(res.status).toBe(202);
    });

    it("limits each provider on its own", async () => {
      await seedKey({ lastCheckAt: new Date(NOW.getTime() - 1000) });
      await seedKey({ type: ConnectionTypes.OPENAI });

      const res = await refresh(buildApp(), await signInOperator(), "openai");

      expect(res.status).toBe(202);
    });

    it("answers 404 for a provider the instance holds no key for", async () => {
      const res = await refresh(buildApp(), await signInOperator(), "cursor");

      expect(res.status).toBe(404);
    });

    it("asks an Operator for no fresh sign-in and no passphrase", async () => {
      await seedKey();
      const cookie = await signInOperator();
      const later = buildApp({
        now: () => new Date(Date.now() + SIXTEEN_MINUTES_MS),
        settingsPassphrase: createSettingsPassphrase("correct horse battery"),
      });

      const res = await refresh(later, cookie);

      expect(res.status).toBe(202);
    });

    it("changes no setting", async () => {
      await seedKey();
      const before = await harness.raw("select * from instance_revision");

      await refresh(buildApp(), await signInOperator());

      expect(await harness.raw("select * from instance_revision")).toEqual(
        before,
      );
    });

    it("answers 401 without a session", async () => {
      const res = await buildApp().request(`${ROOT}/anthropic/refresh`, {
        method: "POST",
        headers: SAME_ORIGIN_HEADERS,
      });

      expect(res.status).toBe(401);
    });

    it("refuses an Operator's API token with 403 human-only", async () => {
      await seedKey();
      const token = await seedApiToken(
        harness.handle,
        kp,
        AccessLevels.EXTERNAL_WRITE,
      );

      const res = await buildApp().request(`${ROOT}/anthropic/refresh`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` },
      });

      expect(res.status).toBe(403);
      expect(await readCode(res)).toBe(ApiErrorCodes.HUMAN_ONLY);
      expect(await readCheckJobs()).toEqual([]);
    });

    it("refuses a signed-in person who is no Operator", async () => {
      await seedKey();

      const res = await refresh(buildApp(), await signInCara());

      expect(res.status).toBe(403);
      expect(await readCode(res)).toBe(ApiErrorCodes.OPERATOR_ONLY);
      expect(await readCheckJobs()).toEqual([]);
    });
  });

  describe("what a Refresh's audit row holds", () => {
    it("names the provider and no setting", async () => {
      await seedKey();

      await refresh(buildApp(), await signInOperator());

      expect(await readAuditRows()).toEqual([
        {
          operation: "refresh-provider-models",
          outcome: "ok",
          target_type: "provider_models",
          setting: null,
          entry_key: ConnectionTypes.ANTHROPIC,
          reason: null,
        },
      ]);
    });

    it("records a refused run with its reason", async () => {
      await refresh(buildApp(), await signInOperator());

      expect(await readAuditRows()).toMatchObject([
        {
          outcome: "denied",
          entry_key: ConnectionTypes.ANTHROPIC,
          reason: ApiErrorCodes.PROVIDER_NOT_CONNECTED,
        },
      ]);
    });

    it("is left out with private-write audit rows off, as no setting changed", async () => {
      await seedKey();
      const app = buildApp({ audit: { privateWrites: false } });

      await refresh(app, await signInOperator());

      expect(await readAuditRows()).toEqual([]);
    });
  });
});
