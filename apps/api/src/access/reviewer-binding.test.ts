import {
  CredentialKinds,
  FakeFailures,
  makeFakeGitHub,
  type FakeGitHub,
} from "github/testing";
import type { Logger } from "logging";
import {
  encryptToken,
  GrantSealedColumns,
  isRepoId,
  isReviewerId,
  isGrantRowId,
  type AppDatabase,
  type RepoId,
} from "persistence";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  KEY_REF,
  buildAuthDeps,
  buildOperatorToken,
  createKeyProvider,
} from "../../test/fixtures";
import {
  AuthChannels,
  type AuthRouteDeps,
  type ViewerPrincipal,
} from "../routes/auth/session/types";
import {
  bindGrantedPullRequestGitHub,
  bindRequestGitHub,
} from "./reviewer-binding";
import { AccessFootings, type RepoAccess } from "./types";
import { AccessLevels } from "types/access-levels";

const VIEWER_TOKEN = "ghu_viewer";
const OPERATOR_PAT = "ghp_operator";
const GRANTED_PR = 7;
const REPO = { owner: "octo", repo: "hello" };
const KNOWN_LOOKING_SHA = "a".repeat(40);
/** Longer than the fast waits together, shorter than octokit's first two. */
const FAST_RETRIES_MS = 2_600;
const FAST_READ_CALLS = 4;

const log: Logger = {
  error: vi.fn(),
  warn: vi.fn(),
  info: vi.fn(),
  debug: vi.fn(),
  child: () => log,
};

function brandRepoId(value: bigint): RepoId {
  if (!isRepoId(value)) {
    throw new Error("fixture repo id failed its guard");
  }
  return value;
}

async function makeSession(kp: AuthRouteDeps["auth"]["keyProvider"]) {
  const reviewerId = BigInt(555);
  const grantId = BigInt(1);
  if (!isReviewerId(reviewerId) || !isGrantRowId(grantId)) {
    throw new Error("fixture session failed its guards");
  }
  const sealed = await encryptToken(kp, KEY_REF, VIEWER_TOKEN, {
    grantId,
    column: GrantSealedColumns.ACCESS_TOKEN,
  });
  if (!sealed.ok) {
    throw new Error("fixture seal failed");
  }
  const session: ViewerPrincipal = {
    id: 1n,
    sessionTokenHash: "hash",
    reviewerId,
    reviewerLogin: "octocat",
    grantId,
    expiresAt: new Date(Date.now() + 60_000),
    createdAt: new Date(),
    ghTokenCiphertext: sealed.value,
    keyRef: KEY_REF,
    scope: AccessLevels.READ,
    channel: AuthChannels.COOKIE,
  };
  return session;
}

type BindReviewerGitHub = AuthRouteDeps["auth"]["bindReviewerGitHub"];

function listTokens(fake: FakeGitHub): string[] {
  return fake.calls.map((call) =>
    "token" in call.credential ? call.credential.token : "",
  );
}

describe("bindRequestGitHub", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("gives up on a failing GitHub in seconds, after four calls", async () => {
    const fetchStub = vi.fn(async () =>
      Response.json({ message: "Server Error" }, { status: 502 }),
    );
    vi.stubGlobal("fetch", fetchStub);
    const kp = createKeyProvider();
    const session = await makeSession(kp);
    const handle = {} as AppDatabase;
    const deps: AuthRouteDeps = { handle, auth: buildAuthDeps(kp) };

    const { github } = bindRequestGitHub(deps, session, log);
    const read = github.fetchRepositoryById(brandRepoId(424242n));
    // Opening the sealed token takes real time, which the faked clock skips.
    await vi.waitFor(() => expect(fetchStub).toHaveBeenCalled());
    await vi.advanceTimersByTimeAsync(FAST_RETRIES_MS);

    expect(await read).toMatchObject({ ok: false, error: { status: 502 } });
    expect(fetchStub).toHaveBeenCalledTimes(FAST_READ_CALLS);
  });
});

describe("bindGrantedPullRequestGitHub", () => {
  let fake: FakeGitHub;
  let deps: AuthRouteDeps;
  let session: ViewerPrincipal;
  const bindReviewerGitHub = vi.fn<BindReviewerGitHub>();

  beforeEach(async () => {
    fake = makeFakeGitHub();
    bindReviewerGitHub.mockReset();
    bindReviewerGitHub.mockImplementation((credential, options) =>
      fake.bindReviewerGitHub(credential, options),
    );
    const kp = createKeyProvider();
    session = await makeSession(kp);
    deps = {
      // The credential touches the table only on a refresh or a bad token.
      handle: {} as AppDatabase,
      auth: {
        ...buildAuthDeps(kp),
        bindReviewerGitHub,
      },
      operatorToken: buildOperatorToken(OPERATOR_PAT),
    };
    fake.failOn(
      "fetchRenderedMediaSources",
      FakeFailures.NOT_FOUND,
      CredentialKinds.REVIEWER,
    );
    fake.failOn(
      "fetchRepoFile",
      FakeFailures.NOT_FOUND,
      CredentialKinds.REVIEWER,
    );
  });

  function makeAccess(footing: RepoAccess["footing"]): RepoAccess {
    const shared = {
      session,
      repoId: brandRepoId(424242n),
      repoFullName: "octo/hello",
      installation: { kind: "owner" },
      ...bindRequestGitHub(deps, session, log),
    } as const;
    if (footing === AccessFootings.OPERATOR) {
      const prNumber = GRANTED_PR;
      return { ...shared, footing, prNumber, viewerCanPush: false };
    }
    return { ...shared, footing, viewerCanPush: true };
  }

  it("retries the granted pull request's denied read on the operator", async () => {
    const access = makeAccess(AccessFootings.OPERATOR);
    const github = await bindGrantedPullRequestGitHub(deps, access, log);

    await github.forRepo(REPO).fetchRenderedMediaSources(GRANTED_PR);

    expect(listTokens(fake)).toEqual([VIEWER_TOKEN, OPERATOR_PAT]);
  });

  it("binds the operator's reads for a person waiting too", async () => {
    const access = makeAccess(AccessFootings.OPERATOR);
    await bindGrantedPullRequestGitHub(deps, access, log);

    const options = bindReviewerGitHub.mock.lastCall?.[1];
    expect(options?.operatorReads).toBeDefined();
    expect(options?.isPersonWaiting).toBe(true);
  });

  it("keeps another pull request's denied read on the viewer", async () => {
    const access = makeAccess(AccessFootings.OPERATOR);
    const github = await bindGrantedPullRequestGitHub(deps, access, log);

    const read = await github.forRepo(REPO).fetchRenderedMediaSources(8);

    expect(read.ok).toBe(false);
    expect(listTokens(fake)).toEqual([VIEWER_TOKEN]);
  });

  it("knows no commit without the row, so a ref read stays the viewer's", async () => {
    const access = makeAccess(AccessFootings.OPERATOR);
    const github = await bindGrantedPullRequestGitHub(deps, access, log);

    await github
      .forRepo(REPO)
      .fetchRepoFile({ path: "a.ts", ref: KNOWN_LOOKING_SHA, maxBytes: 10 });

    expect(listTokens(fake)).toEqual([VIEWER_TOKEN]);
  });

  it("answers a reviewer-footed access with its own binding", async () => {
    const access = makeAccess(AccessFootings.REVIEWER);

    const github = await bindGrantedPullRequestGitHub(deps, access, log);

    expect(github).toBe(access.github);
  });
});
