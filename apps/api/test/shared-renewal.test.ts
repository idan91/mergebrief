// A page opens with several requests at once. When the reviewer's GitHub token
// has expired they all meet the 401 together, and one renewal answers them.
import { makeFakeGitHub, type FakeGitHub } from "github/testing";
import { createSessionAuth, type KeyProvider } from "persistence";
import { waitUntil } from "persistence/testing";
import { AccessLevels } from "types";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createApp, type ApiApp, type AuthDeps } from "../src/index";
import {
  PR_NUMBER,
  SECRET,
  brandReviewerId,
  createKeyProvider,
} from "./fixtures";
import { testLogging, type TestLogging } from "./logging";
import {
  BAD_REFRESH_TOKEN_BODY,
  LISTED_REVIEWER_DEPS,
  UNUSED_INSTALLATION_DEPS,
  arrangeFakeGate,
  buildFakeAuthDeps,
  holdTokenRefresh,
  makeOAuthErrorBody,
  makeTokenSuccess,
  type HeldTokenRefresh,
} from "./reviewer-github";
import { REPO_ID, seedBrief, seedPullRequest } from "./session/fixtures";
import { registerSharedPglite } from "./shared-pglite";
import {
  ACCESS_TOKEN,
  REFRESH_TOKEN,
  seedApiToken,
  seedSignIn,
  type SeededSignIn,
} from "./sign-in";

const PAGE_REQUESTS = 7;
const REACHED_BOUND_MS = 5_000;
const UNANSWERED_BOUND_MS = 2_000;
const CACHES_EXPIRED_MS = 2 * 60 * 1000;
const SESSION_PATH = `/api/repos/${REPO_ID}/pulls/${PR_NUMBER}/session?base=base&head=head-1`;
const FIRST_ROTATION = makeTokenSuccess("ghu_FIRST_ROTATED", "ghr_FIRST");
const SECOND_ROTATION = makeTokenSuccess("ghu_SECOND_ROTATED", "ghr_SECOND");

function makeCookieHeader(signIn: SeededSignIn): Record<string, string> {
  return { Cookie: `__Host-mergebrief_session=${signIn.cookie}` };
}

describe("a token renewal shared by a page's parallel requests", () => {
  const harness = registerSharedPglite();
  let kp: KeyProvider;
  let fake: FakeGitHub;
  let logging: TestLogging;
  let endpoint: HeldTokenRefresh;

  beforeEach(async () => {
    kp = createKeyProvider();
    fake = makeFakeGitHub();
    arrangeFakeGate(fake, { repoId: REPO_ID });
    fake.rejectToken(ACCESS_TOKEN);
    logging = testLogging();
    endpoint = holdTokenRefresh();
    await seedPullRequest(harness.handle);
    await seedBrief(harness.handle, 1);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  function buildApp(oauthBound: Partial<AuthDeps> = {}): ApiApp {
    return createApp({
      logger: logging.logger,
      handle: harness.handle,
      webhookSecret: SECRET,
      auth: { ...buildFakeAuthDeps(kp, fake), ...oauthBound },
      ...UNUSED_INSTALLATION_DEPS,
      ...LISTED_REVIEWER_DEPS,
    });
  }

  function openPage(
    app: ApiApp,
    headers: Record<string, string>,
  ): Promise<Response>[] {
    return Array.from({ length: PAGE_REQUESTS }, async () =>
      app.request(SESSION_PATH, { headers }),
    );
  }

  /** Every request has met the 401 and the first rotation is at GitHub. */
  async function waitForRejections(count: number): Promise<void> {
    await waitUntil(
      () =>
        fake.listCalls("fetchRepositoryById").length >= count &&
        endpoint.calls() > 0,
      REACHED_BOUND_MS,
    );
  }

  async function readStatuses(page: Promise<Response>[]): Promise<number[]> {
    const answers = await Promise.all(page);
    return answers.map((res) => res.status);
  }

  async function findGrant(
    signIn: SeededSignIn,
  ): Promise<{ readonly ghTokenCiphertext: string } | undefined> {
    const found = await createSessionAuth(harness.handle).findSession(
      signIn.cookieHash,
    );
    return found?.grant;
  }

  async function readSealedToken(signIn: SeededSignIn): Promise<string> {
    const grant = await findGrant(signIn);
    if (grant === undefined) {
      throw new Error("the seeded sign-in is gone");
    }
    return grant.ghTokenCiphertext;
  }

  function expectNoCredentialLogged(
    signIn: SeededSignIn,
    sealedToken: string,
  ): void {
    const written = JSON.stringify(logging.lines());
    for (const secret of [
      ACCESS_TOKEN,
      REFRESH_TOKEN,
      signIn.cookie,
      signIn.cookieHash,
      sealedToken,
    ]) {
      expect(written).not.toContain(secret);
    }
  }

  it.each(["cookie", "bearer"])(
    "rotates once for a whole page on a %s credential",
    async (channel) => {
      const app = buildApp();
      const headers =
        channel === "cookie"
          ? makeCookieHeader(await seedSignIn(harness.handle, kp))
          : {
              Authorization: `Bearer ${await seedApiToken(harness.handle, kp, AccessLevels.READ)}`,
            };

      const page = openPage(app, headers);
      await waitForRejections(PAGE_REQUESTS);
      endpoint.answer(FIRST_ROTATION);

      expect(new Set(await readStatuses(page))).toEqual(new Set([200]));
      expect(endpoint.calls()).toBe(1);
    },
  );

  it("rotates again when the new token expires right after", async () => {
    const app = buildApp();
    const signIn = await seedSignIn(harness.handle, kp);
    const page = openPage(app, makeCookieHeader(signIn));
    await waitForRejections(PAGE_REQUESTS);
    endpoint.answer(FIRST_ROTATION);
    await Promise.all(page);
    const first = await readSealedToken(signIn);

    fake.rejectToken(FIRST_ROTATION.access_token);
    endpoint.answer(SECOND_ROTATION);
    const later = Date.now() + CACHES_EXPIRED_MS;
    vi.spyOn(Date, "now").mockReturnValue(later);
    const reopened = openPage(app, makeCookieHeader(signIn));

    expect(new Set(await readStatuses(reopened))).toEqual(new Set([200]));
    expect(endpoint.calls()).toBe(2);
    expect(await readSealedToken(signIn)).not.toBe(first);
  });

  it("ends the sign-in once and answers every request 401 on a refusal", async () => {
    const app = buildApp();
    const signIn = await seedSignIn(harness.handle, kp);
    const before = await readSealedToken(signIn);
    const page = openPage(app, makeCookieHeader(signIn));
    await waitForRejections(PAGE_REQUESTS);
    endpoint.answer(BAD_REFRESH_TOKEN_BODY);

    expect(new Set(await readStatuses(page))).toEqual(new Set([401]));
    expect(endpoint.calls()).toBe(1);
    expect(await findGrant(signIn)).toBeUndefined();
    expectNoCredentialLogged(signIn, before);
  });

  it.each([
    ["GitHub never answers", undefined, 502],
    [
      "GitHub refuses the App's own credentials",
      makeOAuthErrorBody("incorrect_client_credentials"),
      500,
    ],
  ])(
    "keeps the sign-in and renews on the next page when %s",
    async (_cause, answer, status) => {
      const app = buildApp({
        oauthRequestTimeoutMs: UNANSWERED_BOUND_MS,
      });
      const signIn = await seedSignIn(harness.handle, kp);
      const before = await readSealedToken(signIn);
      const failed = openPage(app, makeCookieHeader(signIn));
      await waitForRejections(PAGE_REQUESTS);
      if (answer !== undefined) {
        endpoint.answer(answer);
      }

      expect(new Set(await readStatuses(failed))).toEqual(new Set([status]));
      expect(endpoint.calls()).toBe(1);
      expect(await readSealedToken(signIn)).toBe(before);
      expectNoCredentialLogged(signIn, before);

      endpoint.answer(FIRST_ROTATION);
      const retried = openPage(app, makeCookieHeader(signIn));

      expect(new Set(await readStatuses(retried))).toEqual(new Set([200]));
      expect(endpoint.calls()).toBe(2);
    },
  );

  it("still answers the others when the request that started it is dropped", async () => {
    const app = buildApp();
    const signIn = await seedSignIn(harness.handle, kp);
    const headers = makeCookieHeader(signIn);
    const dropped = new AbortController();
    const first = Promise.resolve(
      app.request(SESSION_PATH, { headers, signal: dropped.signal }),
    ).catch(() => undefined);
    const others = openPage(app, headers);
    await waitForRejections(PAGE_REQUESTS + 1);

    dropped.abort();
    endpoint.answer(FIRST_ROTATION);

    expect(new Set(await readStatuses(others))).toEqual(new Set([200]));
    await first;
    expect(endpoint.calls()).toBe(1);
  });

  it("never shares across people, or across one person's sign-ins", async () => {
    const app = buildApp();
    const other = { id: brandReviewerId(556n), login: "hubot" };
    const signIns = [
      await seedSignIn(harness.handle, kp),
      await seedSignIn(harness.handle, kp),
      await seedSignIn(harness.handle, kp, { reviewer: other }),
    ];
    const pages = signIns.flatMap((signIn) =>
      openPage(app, makeCookieHeader(signIn)),
    );
    await waitForRejections(PAGE_REQUESTS * signIns.length);
    // One database connection serves this suite, so the grants rotate in turn.
    endpoint.answer(FIRST_ROTATION);
    await Promise.all(pages);

    expect(endpoint.calls()).toBe(signIns.length);
    const sealed = await Promise.all(signIns.map(readSealedToken));
    expect(new Set(sealed).size).toBe(signIns.length);
  });
});
