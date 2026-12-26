// A refresh holds its pool client inside the grant's transaction while
// GitHub answers. PGlite has no backend for Postgres to end, so this suite
// runs only against MERGEBRIEF_TEST_POSTGRES_URL: skipped locally when unset,
// red under CI.
import { FakeFailures, makeFakeGitHub, type FakeGitHub } from "github/testing";
import {
  closeDb,
  createDb,
  createSessionAuth,
  createTokenAuth,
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
import { AccessLevels } from "types";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { createApp, type ApiApp, type AuthDeps } from "../src/index";
import {
  PR_NUMBER,
  SAME_ORIGIN_HEADERS,
  SECRET,
  createKeyProvider,
  getRequestUrl,
  hashSha256Hex,
} from "./fixtures";
import { testLogger } from "./logging";
import {
  BAD_REFRESH_TOKEN_BODY,
  LISTED_REVIEWER_DEPS,
  UNUSED_INSTALLATION_DEPS,
  arrangeFakeGate,
  buildFakeAuthDeps,
  holdTokenRefresh,
  makeTokenSuccess,
  type HeldTokenRefresh,
} from "./reviewer-github";
import { REPO_ID, seedBrief, seedPullRequest } from "./session/fixtures";
import { ACCESS_TOKEN, seedSignIn, type SeededSignIn } from "./sign-in";

const databaseUrl = readTestPostgresUrl(process.env);
const HELD_REFRESH_APPLICATION = "api-held-refresh";
const POOL_SIZE = 2;
const OAUTH_BOUND_MS = 1_000;
const CLIENT_END_WAIT_MS = 5_000;
const PAGE_APPLICATION = "api-slow-renewal";
const PAGE_REQUESTS = 7;
const PAGE_POOL_SIZE = 10;
const UNANSWERED_BOUND_MS = 5_000;
const SLOW_TEST_MS = 20_000;
const POLL_MS = 25;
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
  vi.setConfig({ testTimeout: SLOW_TEST_MS });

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
      {
        maxConnections: POOL_SIZE,
        onError: (error) => forwarded.push(error),
      },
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
    readonly endpoint: HeldTokenRefresh;
    /** One api process: its own app, its own pool. */
    startApi(oauthBound?: Partial<AuthDeps>): ApiApp;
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
    return {
      observer,
      fake,
      signIn: await seedSignIn(observer, kp),
      endpoint: holdTokenRefresh(),
      startApi(oauthBound = {}) {
        const handle = createDb(buildNamedPostgresUrl(url, PAGE_APPLICATION), {
          maxConnections: PAGE_POOL_SIZE,
        });
        opened.push(handle);
        return createApp({
          logger: testLogger(),
          handle,
          webhookSecret: SECRET,
          auth: { ...buildFakeAuthDeps(kp, fake), ...oauthBound },
          ...UNUSED_INSTALLATION_DEPS,
          ...LISTED_REVIEWER_DEPS,
        });
      },
    };
  }

  function makeCookieHeader(world: PageWorld): Record<string, string> {
    return { Cookie: `__Host-mergebrief_session=${world.signIn.cookie}` };
  }

  function openPage(app: ApiApp, world: PageWorld): Promise<Response>[] {
    return Array.from({ length: PAGE_REQUESTS }, async () =>
      app.request(SESSION_PATH, { headers: makeCookieHeader(world) }),
    );
  }

  async function readStatuses(page: Promise<Response>[]): Promise<number[]> {
    const answers = await Promise.all(page);
    return answers.map((res) => res.status);
  }

  async function waitForConnections(
    world: PageWorld,
    count: number,
  ): Promise<void> {
    await vi.waitFor(
      async () => {
        expect(
          await countOpenTransactions(world.observer, PAGE_APPLICATION),
        ).toBe(count);
      },
      { timeout: CLIENT_END_WAIT_MS, interval: POLL_MS },
    );
  }

  /** Every request is at the grant's lock, then the lock turns away all but one. */
  async function waitPastLockBound(world: PageWorld): Promise<void> {
    await waitForConnections(world, PAGE_REQUESTS);
    await waitForConnections(world, 1);
  }

  async function findSession(world: PageWorld): Promise<unknown> {
    return createSessionAuth(world.observer).findSession(
      world.signIn.cookieHash,
    );
  }

  it("answers a whole page from one renewal slower than the lock bound", async () => {
    if (databaseUrl === undefined) {
      throw new Error("unreachable");
    }
    const world = await makePageWorld(databaseUrl);
    const page = openPage(world.startApi(), world);
    await waitPastLockBound(world);

    world.endpoint.answer(ROTATED);

    expect(new Set(await readStatuses(page))).toEqual(new Set([200]));
    expect(world.endpoint.calls()).toBe(1);
  });

  it("answers 502 where another process runs the slow renewal", async () => {
    if (databaseUrl === undefined) {
      throw new Error("unreachable");
    }
    const world = await makePageWorld(databaseUrl);
    const renewing = world.startApi().request(SESSION_PATH, {
      headers: makeCookieHeader(world),
    });
    await waitUntil(() => world.endpoint.calls() > 0, CLIENT_END_WAIT_MS);

    const elsewhere = await readStatuses(openPage(world.startApi(), world));
    world.endpoint.answer(ROTATED);

    expect(new Set(elsewhere)).toEqual(new Set([502]));
    expect((await renewing).status).toBe(200);
    expect(world.endpoint.calls()).toBe(1);
  });

  it("asks GitHub once and ends the sign-in when it refuses late", async () => {
    if (databaseUrl === undefined) {
      throw new Error("unreachable");
    }
    const world = await makePageWorld(databaseUrl);
    const page = openPage(world.startApi(), world);
    await waitPastLockBound(world);

    world.endpoint.answer(BAD_REFRESH_TOKEN_BODY);
    const statuses = await readStatuses(page);

    // A waiter reads the grant before or after the renewing request retires it.
    expect(statuses).toContain(401);
    expect(
      statuses.filter((status) => status !== 401 && status !== 502),
    ).toEqual([]);
    expect(world.endpoint.calls()).toBe(1);
    expect(await findSession(world)).toBeUndefined();
  });

  it("keeps the sign-in for the next page when GitHub never answers", async () => {
    if (databaseUrl === undefined) {
      throw new Error("unreachable");
    }
    const world = await makePageWorld(databaseUrl);
    const app = world.startApi({
      oauthRequestTimeoutMs: UNANSWERED_BOUND_MS,
    });
    const page = openPage(app, world);

    expect(new Set(await readStatuses(page))).toEqual(new Set([502]));
    expect(world.endpoint.calls()).toBe(1);
    expect(await findSession(world)).toBeDefined();

    world.endpoint.answer(ROTATED);
    const reopened = await readStatuses(openPage(app, world));
    expect(new Set(reopened)).toEqual(new Set([200]));
  });

  it.each([
    { grant: "ends with it", hasApiToken: false },
    { grant: "lives on for an API token", hasApiToken: true },
  ])(
    "answers 401 after a sign-out when the grant $grant",
    async ({ hasApiToken }) => {
      if (databaseUrl === undefined) {
        throw new Error("unreachable");
      }
      const world = await makePageWorld(databaseUrl);
      if (hasApiToken) {
        await createTokenAuth(world.observer).mintToken({
          scope: AccessLevels.READ,
          userId: world.signIn.reviewerId,
          name: "ci-token",
          tokenHash: hashSha256Hex(world.signIn.cookieHash),
          grantId: world.signIn.grantId,
          expiresAt: null,
        });
      }
      const app = world.startApi();
      const page = openPage(app, world);
      await waitPastLockBound(world);

      const signedOut = app.request("/api/auth/logout", {
        method: "POST",
        headers: { ...makeCookieHeader(world), ...SAME_ORIGIN_HEADERS },
      });
      await waitForConnections(world, 2);
      world.endpoint.answer(ROTATED);

      expect(new Set(await readStatuses(page))).toEqual(new Set([401]));
      expect((await signedOut).status).toBe(204);
      expect(await findSession(world)).toBeUndefined();
    },
  );

  it("keeps the sign-in when Postgres ends the renewal others wait for", async () => {
    if (databaseUrl === undefined) {
      throw new Error("unreachable");
    }
    const world = await makePageWorld(databaseUrl);
    const app = world.startApi();
    const page = openPage(app, world);
    await waitPastLockBound(world);

    await terminateIdleTransactions(world.observer, PAGE_APPLICATION);
    world.endpoint.answer(ROTATED);
    const statuses = await readStatuses(page);

    expect(statuses.filter((status) => status !== 502)).toEqual([500]);
    expect(await findSession(world)).toBeDefined();
  });
});
