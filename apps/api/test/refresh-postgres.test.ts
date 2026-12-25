// A refresh holds its pool client inside the grant's transaction while
// GitHub answers. PGlite has no backend for Postgres to end, so this suite
// runs only against MERGEBRIEF_TEST_POSTGRES_URL: skipped locally when unset,
// red under CI.
import { setTimeout as sleep } from "node:timers/promises";
import { FakeFailures, makeFakeGitHub, type FakeGitHub } from "github/testing";
import {
  closeDb,
  createDb,
  createSessionAuth,
  ensureAppSchema,
  type AppDatabase,
} from "persistence";
import {
  buildNamedPostgresUrl,
  countOpenTransactions,
  readTestPostgresUrl,
  terminateIdleTransactions,
  waitUntil,
} from "persistence/testing";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { createApp, type ApiApp } from "../src/index";
import {
  PR_NUMBER,
  SAME_ORIGIN_HEADERS,
  SECRET,
  createKeyProvider,
  getRequestUrl,
} from "./fixtures";
import { testLogger } from "./logging";
import {
  LISTED_REVIEWER_DEPS,
  UNUSED_INSTALLATION_DEPS,
  arrangeFakeGate,
  buildFakeAuthDeps,
  holdTokenRefresh,
  makeTokenSuccess,
} from "./reviewer-github";
import { REPO_ID, seedBrief, seedPullRequest } from "./session/fixtures";
import { ACCESS_TOKEN, seedSignIn, type SeededSignIn } from "./sign-in";

const databaseUrl = readTestPostgresUrl(process.env);
const HELD_REFRESH_APPLICATION = "api-held-refresh";
const POOL_SIZE = 2;
const OAUTH_BOUND_MS = 1_000;
const CLIENT_END_WAIT_MS = 5_000;
const PAGE_APPLICATION = "api-shared-renewal";
const PAGE_REQUESTS = 7;
const PAGE_POOL_SIZE = 10;
const SETTLE_MS = 200;
const SESSION_PATH = `/api/repos/${REPO_ID}/pulls/${PR_NUMBER}/session?base=base&head=head-1`;
const ROTATED = makeTokenSuccess("ghu_ROTATED", "ghr_ROTATED");

/** GitHub's token endpoint never answers; `onReached` fires once it is hit. */
function stubHungTokenRefresh(onReached: () => void): void {
  vi.stubGlobal(
    "fetch",
    vi.fn((input: string | URL | Request, init?: RequestInit) => {
      const url = getRequestUrl(input);
      if (!url.includes("/login/oauth/access_token")) {
        return Promise.reject(new Error(`unexpected fetch: ${url}`));
      }
      onReached();
      return new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () => {
          reject(init.signal?.reason);
        });
      });
    }),
  );
}

describe.skipIf(databaseUrl === undefined)("refresh on real Postgres", () => {
  const opened: AppDatabase[] = [];

  beforeAll(async () => {
    if (databaseUrl === undefined) {
      throw new Error("unreachable");
    }
    const ensured = await ensureAppSchema(databaseUrl, { autoMigrate: true });
    if (!ensured.ok) {
      throw new Error(ensured.error.message);
    }
  });

  afterEach(async () => {
    vi.unstubAllGlobals();
    for (const handle of opened.splice(0)) {
      await closeDb(handle);
    }
  });

  it("answers 500 and keeps the session when Postgres ends a held refresh", async () => {
    if (databaseUrl === undefined) {
      throw new Error("unreachable");
    }
    const uncaught: unknown[] = [];
    function recordUncaught(error: unknown): void {
      uncaught.push(error);
    }
    process.on("uncaughtException", recordUncaught);
    const forwarded: Error[] = [];
    const handle = createDb(
      buildNamedPostgresUrl(databaseUrl, HELD_REFRESH_APPLICATION),
      { maxConnections: POOL_SIZE, onError: (error) => forwarded.push(error) },
    );
    const observer = createDb(databaseUrl);
    opened.push(handle, observer);
    const kp = createKeyProvider();
    const fake = makeFakeGitHub();
    fake.failOn("listUserInstallations", FakeFailures.UNAUTHORIZED);
    let refreshReached = false;
    stubHungTokenRefresh(() => {
      refreshReached = true;
    });
    const signIn = await seedSignIn(handle, kp);
    const app = createApp({
      logger: testLogger(),
      handle,
      webhookSecret: SECRET,
      auth: {
        ...buildFakeAuthDeps(kp, fake),
        oauthRequestTimeoutMs: OAUTH_BOUND_MS,
      },
      ...UNUSED_INSTALLATION_DEPS,
    });

    const pending = app.request("/api/inbox", {
      headers: { Cookie: `__Host-mergebrief_session=${signIn.cookie}` },
    });
    await waitUntil(() => refreshReached, CLIENT_END_WAIT_MS);
    const ended = await terminateIdleTransactions(
      observer,
      HELD_REFRESH_APPLICATION,
    );
    await waitUntil(
      () => forwarded.length + uncaught.length > 0,
      CLIENT_END_WAIT_MS,
    );
    const res = await pending;
    process.off("uncaughtException", recordUncaught);

    expect(ended).toBe(1);
    expect(uncaught).toEqual([]);
    expect(res.status).toBe(500);
    const kept = await createSessionAuth(handle).findSession(signIn.cookieHash);
    expect(kept?.grant.id).toBe(signIn.grantId);
    await createSessionAuth(handle).deleteSession(signIn.cookieHash);
  });

  interface PageWorld {
    readonly observer: AppDatabase;
    readonly fake: FakeGitHub;
    readonly signIn: SeededSignIn;
    readonly headers: Record<string, string>;
    /** One api process: its own app, its own pool. */
    startApi(): ApiApp;
  }

  async function makePageWorld(url: string): Promise<PageWorld> {
    const observer = createDb(url);
    opened.push(observer);
    const kp = createKeyProvider();
    const fake = makeFakeGitHub();
    arrangeFakeGate(fake, { repoId: REPO_ID });
    fake.rejectToken(ACCESS_TOKEN);
    await seedPullRequest(observer);
    await seedBrief(observer, 1);
    const signIn = await seedSignIn(observer, kp);
    return {
      observer,
      fake,
      signIn,
      headers: { Cookie: `__Host-mergebrief_session=${signIn.cookie}` },
      startApi() {
        const handle = createDb(buildNamedPostgresUrl(url, PAGE_APPLICATION), {
          maxConnections: PAGE_POOL_SIZE,
        });
        opened.push(handle);
        return createApp({
          logger: testLogger(),
          handle,
          webhookSecret: SECRET,
          auth: buildFakeAuthDeps(kp, fake),
          ...UNUSED_INSTALLATION_DEPS,
          ...LISTED_REVIEWER_DEPS,
        });
      },
    };
  }

  function openPage(app: ApiApp, world: PageWorld): Promise<Response>[] {
    return Array.from({ length: PAGE_REQUESTS }, async () =>
      app.request(SESSION_PATH, { headers: world.headers }),
    );
  }

  async function waitForRejections(
    fake: FakeGitHub,
    count: number,
  ): Promise<void> {
    await waitUntil(
      () => fake.listCalls("fetchRepositoryById").length >= count,
      CLIENT_END_WAIT_MS,
    );
    // Past the 401 each request asks for the grant or joins; let that settle.
    await sleep(SETTLE_MS);
  }

  it.each([
    { processes: 1, held: 1 },
    { processes: 2, held: 2 },
  ])(
    "rotates once, holding $held of the pool, on api processes: $processes",
    async ({ processes, held }) => {
      if (databaseUrl === undefined) {
        throw new Error("unreachable");
      }
      const world = await makePageWorld(databaseUrl);
      const endpoint = holdTokenRefresh();
      const apps = Array.from({ length: processes }, () => world.startApi());

      const pages = apps.flatMap((app) => openPage(app, world));
      await waitForRejections(world.fake, pages.length);
      const open = await countOpenTransactions(
        world.observer,
        PAGE_APPLICATION,
      );
      endpoint.answer(ROTATED);
      const answers = await Promise.all(pages);

      expect(open).toBe(held);
      expect(endpoint.calls()).toBe(1);
      expect(answers.map((res) => res.status)).toEqual(pages.map(() => 200));
    },
  );

  it("answers every waiting request 401 after a sign-out meanwhile", async () => {
    if (databaseUrl === undefined) {
      throw new Error("unreachable");
    }
    const world = await makePageWorld(databaseUrl);
    const endpoint = holdTokenRefresh();
    const app = world.startApi();
    const page = openPage(app, world);
    await waitForRejections(world.fake, page.length);

    const signedOut = app.request("/api/auth/logout", {
      method: "POST",
      headers: { ...world.headers, ...SAME_ORIGIN_HEADERS },
    });
    await sleep(SETTLE_MS);
    endpoint.answer(ROTATED);
    const answers = await Promise.all(page);

    expect((await signedOut).status).toBe(204);
    expect(answers.map((res) => res.status)).toEqual(page.map(() => 401));
    const sessions = createSessionAuth(world.observer);
    expect(await sessions.findSession(world.signIn.cookieHash)).toBeUndefined();
  });

  it("fails only the request whose connection Postgres ends", async () => {
    if (databaseUrl === undefined) {
      throw new Error("unreachable");
    }
    const world = await makePageWorld(databaseUrl);
    const endpoint = holdTokenRefresh();
    const app = world.startApi();
    const page = openPage(app, world);
    await waitForRejections(world.fake, page.length);

    await terminateIdleTransactions(world.observer, PAGE_APPLICATION);
    endpoint.answer(ROTATED);
    const answers = await Promise.all(page);
    const reopened = await Promise.all(openPage(app, world));

    const [failed, ...renewed] = answers
      .map((res) => res.status)
      .toSorted((left, right) => right - left);
    expect(failed).toBe(500);
    expect(new Set(renewed)).toEqual(new Set([200]));
    expect(reopened.map((res) => res.status)).toEqual(page.map(() => 200));
  });
});
