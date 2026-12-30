// The stack poll's open list over PGlite, on the real octokit: what one
// viewer's poll asks GitHub again, and what it never takes from another's.
import { bindReviewerGitHub, createUserOctokit } from "github";
import { makeFakeGitHub, type FakeGitHub } from "github/testing";
import { createTenantRepository, type KeyProvider } from "persistence";
import { PrStates } from "types/pull-requests";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createApp, type ApiApp, type AuthDeps } from "../src/index";
import {
  INSTALLATION_ID,
  PR_NUMBER,
  REPO_SLUG,
  REVIEWER_ID,
  SECRET,
  brandInstallationId,
  brandRepoId,
  brandReviewerId,
  createKeyProvider,
} from "./fixtures";
import { testLogger } from "./logging";
import {
  ROTATED_ACCESS_TOKEN,
  UNUSED_INSTALLATION_DEPS,
  arrangeFakeGate,
  buildFakeAuthDeps,
} from "./reviewer-github";
import { ACCESS_TOKEN, seedSignIn } from "./sign-in";
import { registerSharedPglite } from "./shared-pglite";

const REPO_ID = 424242;
const CTX = { installationId: brandInstallationId(BigInt(INSTALLATION_ID)) };
const STACK_PATH = `/api/repos/${String(REPO_ID)}/pulls/${String(PR_NUMBER)}/stack`;
const POLL_MS = 30_000;
const FULL_READ_AFTER_MS = 5 * 60_000;
const TEN_MINUTES_MS = 10 * 60_000;
const OTHER_TOKEN = "ghu_OTHER_VIEWER_PLAINTEXT";

interface ListRequest {
  readonly token: string;
  readonly tag: string | null;
  readonly status: number;
}

function makeListedPull(number: number, head: string, base: string): unknown {
  const repo = { name: "hello", owner: { login: "octo" } };
  return {
    number,
    title: `PR ${String(number)}`,
    draft: false,
    head: { ref: head, repo },
    base: { ref: base, repo },
  };
}

// A forward-only clock offset: octokit's limiter groups are module-global,
// and rewinding the clock under them poisons later calls in the file.
const realNow = Date.now.bind(Date);
let clockOffsetMs = 0;

describe("conditional stack poll", () => {
  const harness = registerSharedPglite();
  let kp: KeyProvider;
  let fake: FakeGitHub;
  let cookie: string;
  let app: ApiApp;
  let listed: unknown[];
  let deadTokens: Set<string>;
  let requests: ListRequest[];
  /** One tag for every list, whatever it holds. */
  let stuckTag: string | undefined;

  /** GitHub's list endpoint: a tag matches only under the token it was cut for. */
  async function answerList(
    _input: string | URL | Request,
    init?: RequestInit,
  ): Promise<Response> {
    const headers = new Headers(init?.headers);
    const token = (headers.get("authorization") ?? "").replace("token ", "");
    const tag = headers.get("if-none-match");
    const etag = stuckTag ?? `W/"${token}:${JSON.stringify(listed)}"`;
    const isRefused = deadTokens.has(token);
    const refusedOrFresh = isRefused ? 401 : 200;
    const status = !isRefused && tag === etag ? 304 : refusedOrFresh;
    requests.push({ token, tag, status });
    return new Response(status === 304 ? null : JSON.stringify(listed), {
      status,
      headers: { "content-type": "application/json", etag },
    });
  }

  function buildAuth(): AuthDeps {
    const auth = buildFakeAuthDeps(kp, fake);
    return {
      ...auth,
      bindReviewerGitHub(credential, options) {
        const github = auth.bindReviewerGitHub(credential, options);
        const wire = bindReviewerGitHub(credential, {
          log: options.log,
          octokitFactory: (token) =>
            createUserOctokit(token, { throttle: false, fetch: answerList }),
        });
        return {
          ...github,
          forRepo: (repo) => ({
            ...github.forRepo(repo),
            listOpenPullRequests: (held) =>
              wire.forRepo(repo).listOpenPullRequests(held),
          }),
        };
      },
    };
  }

  beforeEach(async () => {
    vi.spyOn(Date, "now").mockImplementation(() => realNow() + clockOffsetMs);
    kp = createKeyProvider();
    fake = makeFakeGitHub();
    ({ cookie } = await seedSignIn(harness.handle, kp));
    arrangeFakeGate(fake, { repoId: REPO_ID });
    await createTenantRepository(harness.handle, CTX).pullRequests.upsert({
      repoId: brandRepoId(BigInt(REPO_ID)),
      prNumber: PR_NUMBER,
      repoSlug: REPO_SLUG,
      title: "Add thing",
      state: PrStates.OPEN,
    });
    requests = [];
    stuckTag = undefined;
    deadTokens = new Set();
    listed = [
      makeListedPull(8, "feature/tip", "feature/mid"),
      makeListedPull(PR_NUMBER, "feature/mid", "main"),
    ];
    app = createApp({
      logger: testLogger(),
      handle: harness.handle,
      webhookSecret: SECRET,
      auth: buildAuth(),
      ...UNUSED_INSTALLATION_DEPS,
    });
  });

  async function poll(session = cookie): Promise<unknown> {
    const res = await app.request(STACK_PATH, {
      headers: { Cookie: `__Host-mergebrief_session=${session}` },
    });
    return { status: res.status, body: await res.json() };
  }

  it("answers an unchanged list on a 304 and a changed one in full", async () => {
    const first = await poll();
    clockOffsetMs += POLL_MS;
    const unchanged = await poll();
    listed = [makeListedPull(9, "feature/top", "feature/tip"), ...listed];
    clockOffsetMs += POLL_MS;
    const changed = await poll();

    expect(requests.map(({ status }) => status)).toEqual([200, 304, 200]);
    expect(unchanged).toEqual(first);
    expect(changed).toMatchObject({
      body: {
        stack: { members: [{ number: 7 }, { number: 8 }, { number: 9 }] },
      },
    });
  });

  it("asks for a second viewer with none of the first one's tags", async () => {
    const other = await seedSignIn(harness.handle, kp, {
      reviewer: {
        id: brandReviewerId(BigInt(REVIEWER_ID + 1)),
        login: "hubot",
      },
      accessToken: OTHER_TOKEN,
      refreshToken: "ghr_OTHER_VIEWER_PLAINTEXT",
    });
    await poll();
    await poll(other.cookie);
    clockOffsetMs += POLL_MS;
    await poll(other.cookie);

    expect(requests).toEqual([
      { token: ACCESS_TOKEN, tag: null, status: 200 },
      { token: OTHER_TOKEN, tag: null, status: 200 },
      {
        token: OTHER_TOKEN,
        tag: expect.stringContaining(OTHER_TOKEN),
        status: 304,
      },
    ]);
  });

  it("reads the list in full once under a refreshed token", async () => {
    await poll();
    deadTokens.add(ACCESS_TOKEN);
    clockOffsetMs += POLL_MS;
    const refreshed = await poll();
    clockOffsetMs += POLL_MS;
    await poll();

    expect(refreshed).toMatchObject({ status: 200 });
    expect(requests.map(({ token, status }) => [token, status])).toEqual([
      [ACCESS_TOKEN, 200],
      [ACCESS_TOKEN, 401],
      [ROTATED_ACCESS_TOKEN, 200],
      [ROTATED_ACCESS_TOKEN, 304],
    ]);
  });

  it("forgets a list nobody polled for ten minutes", async () => {
    await poll();
    clockOffsetMs += TEN_MINUTES_MS;
    await poll();

    expect(requests.map(({ tag }) => tag)).toEqual([null, null]);
  });

  it("reads in full every five minutes between the polls that do not", async () => {
    await poll();
    for (let waited = 0; waited < FULL_READ_AFTER_MS; waited += POLL_MS) {
      clockOffsetMs += POLL_MS;
      await poll();
    }

    const tagged = requests.map(({ tag }) => tag !== null);
    const between = FULL_READ_AFTER_MS / POLL_MS - 1;
    expect(tagged).toEqual([
      false,
      ...Array.from({ length: between }, () => true),
      false,
    ]);
  });

  it("sends no tag again once one stayed on a changed list", async () => {
    stuckTag = 'W/"stuck"';
    await poll();
    listed = [makeListedPull(PR_NUMBER, "feature/mid", "main")];
    clockOffsetMs += FULL_READ_AFTER_MS;
    const corrected = await poll();
    clockOffsetMs += POLL_MS;
    await poll();

    expect(corrected).toMatchObject({ body: { stack: null } });
    expect(requests.map(({ tag }) => tag)).toEqual([null, null, null]);
  });
});
