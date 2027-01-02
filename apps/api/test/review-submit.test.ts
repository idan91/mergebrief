// POST /api/repos/:repoId/pulls/:prNumber/review over the PGlite harness. The
// route's own GitHub calls reach the `github/testing` fake through the
// reviewer binding; the repo gate and the OAuth refresh still answer over
// `fetch`. Pins that the route never writes the checkpoint, the webhook is
// its only writer. The github suite owns the wire-to-domain mapping.
import { EXPECTED_VIEWER_HEADER, type PreviewReviewResponse } from "contract";
import {
  GitHubApiErrorCodes,
  RenewalFailureCodes,
  type AddReviewThreadInput,
  type GitHubApiError,
  type ReviewerRepoClient,
  ReviewEvents,
  ReviewSubjectTypes,
} from "github";
import {
  FakeFailures,
  makeFakeGitHub,
  type FakeGitHub,
  type FakeReview,
  type GitHubOperation,
} from "github/testing";
import {
  createReviewAttempts,
  createArtifactStore,
  createTenantRepository,
  type AppDatabase,
  type BriefRowId,
  type DraftAnchor,
  type KeyProvider,
  type ScopeContext,
  PUBLISH_CLAIM_LEASE_MS,
} from "persistence";
import {
  type AnchorStatus,
  AnchorStatuses,
  CommentAnchorKinds,
  DiffSides,
  DispositionDecisions,
  DispositionEvidenceKinds,
  AccessLevels,
  PrStates,
  ReviewOutcomes,
} from "types";
import { stampDraftAnchorStatus } from "persistence/testing";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createApp, type ApiApp } from "../src/index";
import { testLogger, testLogging } from "./logging";
import { BRIEF_BODY } from "./session/fixtures";
import {
  INSTALLATION_ID,
  PR_NUMBER,
  REPO_SLUG,
  REVIEWER_ID,
  SECRET,
  brandInstallationId,
  brandRepoId,
  brandReviewerId,
  buildOperatorToken,
  createKeyProvider,
  SAME_ORIGIN_HEADERS,
} from "./fixtures";
import { spyPullRequestLookups } from "./pull-request-lookups";
import {
  ROTATED_ACCESS_TOKEN,
  arrangeFakePullRequest,
  makeFakePullRequestInfo,
  arrangeFakeRepository,
  buildFakeAuthDeps,
  buildFakeInstallationDeps,
  buildOverriddenAuthDeps,
  listFakeCallTokens,
  arrangeFakeGate,
  OPERATOR_GATE_CALLS,
  listCallTokens,
  listCallsPastGate,
  type RepoClientOverrides,
} from "./reviewer-github";
import { ACCESS_TOKEN, seedSignIn, seedApiToken } from "./sign-in";
import {
  openPerTestPglite,
  registerSharedPglite,
  type SharedPglite,
} from "./shared-pglite";
import { STORED_BODY_VERSION } from "brief-core/artifact";

// Headroom for the PGlite harness; fake clocks stay out, they poison octokit.
vi.setConfig({ testTimeout: 30_000 });

const REPO_ID = 424242;
const COMMIT_ID = "c".repeat(40);
const BASE_SHA = "d".repeat(40);
const STALE_REVIEW_ID = 500n;
const OPERATOR_PAT = "ghp_OPERATOR_PAT";

const CTX = { installationId: brandInstallationId(BigInt(INSTALLATION_ID)) };
const OWNER: ScopeContext = {
  ownerUserId: brandReviewerId(BigInt(REVIEWER_ID)),
};
const REVIEWER = brandReviewerId(BigInt(REVIEWER_ID));

/** What a request for several threads answers once GitHub limits it. */
const RATE_LIMITED: GitHubApiError = {
  code: GitHubApiErrorCodes.RATE_LIMITED,
  status: 403,
  message: "failed to add review thread: GitHub API returned status 403",
};

/** GitHub took the submit and the answer never came back. */
const LOST_ANSWER: GitHubApiError = {
  code: GitHubApiErrorCodes.REQUEST_FAILED,
  status: 502,
  message:
    "failed to submit pull request review: GitHub API returned status 502",
};

const SWAPPED_COMMENTS = [
  { path: "src/a.ts", body: "anchored note" },
  { path: "src/a.ts", body: "added on GitHub" },
];

// ---------------------------------------------------------------------------
// GitHub as the fake holds it.
// ---------------------------------------------------------------------------

interface GitHubArrangement {
  readonly fullName?: string;
  readonly reviews?: readonly FakeReview[];
  readonly rejectedAnchorPaths?: readonly string[];
}

/** The repository the fresh re-resolve reads and the PR the review lands on. */
function arrangeGitHub(
  fake: FakeGitHub,
  arrangement: GitHubArrangement = {},
): void {
  const fullName = arrangement.fullName ?? REPO_SLUG;
  arrangeFakeRepository(fake, REPO_ID, fullName);
  arrangeFakePullRequest(fake, {
    info: {
      ...makeFakePullRequestInfo({ repoId: REPO_ID }),
      headSha: COMMIT_ID,
      baseSha: BASE_SHA,
      authorLogin: "author",
    },
    repoId: REPO_ID,
    fullName,
    reviews: arrangement.reviews ?? [],
    rejectedAnchorPaths: arrangement.rejectedAnchorPaths ?? [],
  });
}

/** A pending review an earlier request left on GitHub. */
function makeStalePendingReview(bodies: readonly string[]): FakeReview {
  return {
    reviewId: STALE_REVIEW_ID,
    reviewNodeId: "PRR_stale",
    state: "PENDING",
    body: "",
    comments: bodies.map((body) => ({ path: "src/a.ts", body })),
  };
}

function countCalls(fake: FakeGitHub, operation: GitHubOperation): number {
  return fake.listCalls(operation).length;
}

/** Every thread asked for, in order, whether it shared a request or not. */
function listThreadInputs(fake: FakeGitHub): unknown[] {
  const threadCalls = fake.calls.filter(
    (call) =>
      call.operation === "addPullRequestReviewThread" ||
      call.operation === "addPullRequestReviewThreads",
  );
  return threadCalls.flatMap((call) => call.input);
}

function listThreadBodies(fake: FakeGitHub): unknown[] {
  return listThreadInputs(fake).map((input) =>
    typeof input === "object" && input !== null && "body" in input
      ? input.body
      : undefined,
  );
}

function listSubmitInputs(fake: FakeGitHub): unknown[] {
  return fake.listCalls("submitPullRequestReview").map((call) => call.input);
}

/** The submit mutation's body, which is where a rejected anchor ends up. */
function readSubmitBody(fake: FakeGitHub): string {
  const [input] = listSubmitInputs(fake);
  const hasBody =
    typeof input === "object" && input !== null && "body" in input;
  if (!hasBody || typeof input.body !== "string") {
    throw new Error("no body on the submit");
  }
  return input.body;
}

/** The pending review's node id the submit mutation named. */
function readSubmittedNodeId(fake: FakeGitHub): string {
  const [input] = listSubmitInputs(fake);
  const hasNodeId =
    typeof input === "object" && input !== null && "reviewNodeId" in input;
  if (!hasNodeId || typeof input.reviewNodeId !== "string") {
    throw new Error("no submit mutation was made");
  }
  return input.reviewNodeId;
}

/** A second reviewer client on the fake, to read GitHub after the request. */
function bindProbeClient(fake: FakeGitHub): ReviewerRepoClient {
  const credential = {
    readToken: async () => ({ ok: true, value: "probe-token" }) as const,
    renewToken: async () =>
      ({ ok: false, error: { code: RenewalFailureCodes.REFUSED } }) as const,
  };
  const [owner = "", repo = ""] = REPO_SLUG.split("/");
  return fake
    .bindReviewerGitHub(credential, { log: testLogger() })
    .forRepo({ owner, repo });
}

async function findPendingReview(fake: FakeGitHub): Promise<unknown> {
  const pending =
    await bindProbeClient(fake).findPendingPullRequestReview(PR_NUMBER);
  return pending.ok ? pending.value : pending.error;
}

async function readReviewPublished(
  fake: FakeGitHub,
  reviewId: number,
): Promise<boolean> {
  const published = await bindProbeClient(fake).hasPullRequestReviewPublished({
    prNumber: PR_NUMBER,
    reviewId: BigInt(reviewId),
  });
  return published.ok && published.value;
}

// ---------------------------------------------------------------------------
// Seeding.
// ---------------------------------------------------------------------------

async function seedPullRequest(
  handle: AppDatabase,
  scope: ScopeContext = CTX,
): Promise<void> {
  await createTenantRepository(handle, scope).pullRequests.upsert({
    repoId: brandRepoId(BigInt(REPO_ID)),
    prNumber: PR_NUMBER,
    repoSlug: REPO_SLUG,
    state: PrStates.OPEN,
  });
}

/**
 * The Brief the submit names, plus the drafts the session holds, one
 * single-line anchor and one multi-line range on the old side. They ARE the
 * review's comments; nothing about them rides on the request.
 */
async function seedSessionDrafts(
  handle: AppDatabase,
  bodies: readonly string[] = ["anchored note", "multi-line note"],
  scope: ScopeContext = CTX,
): Promise<BriefRowId> {
  const repo = createTenantRepository(handle, scope);
  const pr = await repo.pullRequests.getByNumber(
    brandRepoId(BigInt(REPO_ID)),
    PR_NUMBER,
  );
  if (pr === undefined) {
    throw new Error("seed: pr missing");
  }
  const brief = await createArtifactStore(handle, scope).briefs.write({
    pullRequestId: pr.id,
    baseSha: BASE_SHA,
    headSha: COMMIT_ID,
    headIndex: 1,
    commitCount: 1,
    provider: "anthropic",
    model: "claude",
    effort: "high",
    bodyVersion: STORED_BODY_VERSION,
    body: BRIEF_BODY,
    usedGroupIds: [],
  });
  const anchors: DraftAnchor[] = [
    {
      kind: CommentAnchorKinds.LINE,
      file: "src/a.ts",
      side: DiffSides.NEW,
      startLine: 12,
      endLine: 12,
    },
    {
      kind: CommentAnchorKinds.LINE,
      file: "src/b.ts",
      side: DiffSides.OLD,
      startLine: 25,
      endLine: 30,
    },
  ];
  for (const [index, body] of bodies.entries()) {
    const anchor = anchors[index % anchors.length];
    if (anchor === undefined) {
      throw new Error("seed: no anchor");
    }
    await writeDraft(handle, brief.id, anchor, body, scope);
  }
  return brief.id;
}

/** The Brief for a push that left every reviewed line where it was. */
async function seedNextBrief(
  handle: AppDatabase,
  headSha: string,
): Promise<void> {
  const pr = await createTenantRepository(handle, CTX).pullRequests.getByNumber(
    brandRepoId(BigInt(REPO_ID)),
    PR_NUMBER,
  );
  if (pr === undefined) {
    throw new Error("seed: pr missing");
  }
  const artifacts = createArtifactStore(handle, CTX);
  await artifacts.hunkSpans.write({
    pullRequestId: pr.id,
    baselineSha: COMMIT_ID,
    headSha,
    spans: [
      {
        file: "src/other.ts",
        hunks: [{ oldStart: 1, oldLines: 1, newStart: 1, newLines: 1 }],
      },
    ],
  });
  await artifacts.briefs.write({
    pullRequestId: pr.id,
    baseSha: BASE_SHA,
    headSha,
    headIndex: 2,
    commitCount: 2,
    provider: "anthropic",
    model: "claude",
    effort: "high",
    bodyVersion: STORED_BODY_VERSION,
    body: BRIEF_BODY,
    usedGroupIds: [],
  });
}

/** One draft through the reviewer's own draft action; answers its row id. */
async function writeDraft(
  handle: AppDatabase,
  briefId: BriefRowId,
  anchor: DraftAnchor,
  body: string,
  scope: ScopeContext = CTX,
): Promise<bigint> {
  const written = await createTenantRepository(
    handle,
    scope,
  ).reviewSessions.addDraft(
    { briefId, reviewerId: REVIEWER },
    { anchor, body },
  );
  if (!written.ok) {
    throw new Error("seed: draft failed");
  }
  return written.value.id;
}

// ---------------------------------------------------------------------------
// Request helpers.
// ---------------------------------------------------------------------------

const SUBMIT_PATH = `/api/repos/${REPO_ID}/pulls/${PR_NUMBER}/review?base=${BASE_SHA}&head=${COMMIT_ID}`;

function makeValidBody(): Record<string, unknown> {
  return { outcome: "request-changes", body: "overall verdict" };
}

/** The wire code an error response carries. */
async function readWireCode(res: Response): Promise<string> {
  const body: unknown = await res.json();
  if (typeof body !== "object" || body === null || !("code" in body)) {
    throw new Error("no wire code on the response");
  }
  return String(body.code);
}

/** The review id a 201 answered with. */
async function readReviewId(res: Response): Promise<number> {
  const body: unknown = await res.json();
  const hasId = typeof body === "object" && body !== null && "reviewId" in body;
  if (!hasId || typeof body.reviewId !== "number") {
    throw new Error("no review id on the response");
  }
  return body.reviewId;
}

async function readDraftStatuses(harness: SharedPglite): Promise<string[]> {
  const rows = await harness.raw(
    "select status from review_draft_comment order by id",
  );
  return rows.map((row) => String(row["status"]));
}

const PREVIEW_PATH = SUBMIT_PATH.replace("/review?", "/review/preview?");
const CONFIRM_PATH = SUBMIT_PATH.replace("/review?", "/review/confirm?");
const HISTORY_PATH = SUBMIT_PATH.replace("/review?", "/reviews/shared?");

async function postSubmit(
  app: ApiApp,
  cookie: string | undefined,
  body: unknown,
): Promise<Response> {
  const preview = await postReview(app, cookie, body, PREVIEW_PATH);
  if (!preview.ok) {
    return preview;
  }
  const { previewId } = (await preview.json()) as PreviewReviewResponse;
  return postReview(app, cookie, { previewId }, CONFIRM_PATH);
}

async function postReview(
  app: ApiApp,
  cookie: string | undefined,
  body: unknown,
  path = SUBMIT_PATH,
  expectedViewer = String(REVIEWER_ID),
): Promise<Response> {
  const headers: Record<string, string> = {
    ...SAME_ORIGIN_HEADERS,
    [EXPECTED_VIEWER_HEADER]: expectedViewer,
    "content-type": "application/json",
  };

  if (cookie !== undefined) {
    headers["cookie"] = `__Host-mergebrief_session=${cookie}`;
  }

  return await app.request(path, {
    method: "POST",
    headers,
    body: JSON.stringify(body),
  });
}

/**
 * One more draft on the same session, carrying a carry-over verdict on its
 * coordinates. `orphaned` is the one the submit refuses; `moved` still posts.
 */
async function seedCarriedDraft(
  handle: AppDatabase,
  briefId: BriefRowId,
  anchorStatus: AnchorStatus,
  body = "carried note",
): Promise<string> {
  const draftId = await writeDraft(
    handle,
    briefId,
    {
      kind: CommentAnchorKinds.LINE,
      file: "src/c.ts",
      side: DiffSides.NEW,
      startLine: 40,
      endLine: 40,
    },
    body,
  );
  await stampDraftAnchorStatus(handle, draftId, anchorStatus);
  return String(draftId);
}

/** One draft whose range starts on the base and ends on the head. */
async function seedTwoSideDraft(
  handle: AppDatabase,
  briefId: BriefRowId,
  body = "crosses sides",
): Promise<void> {
  await writeDraft(
    handle,
    briefId,
    {
      kind: CommentAnchorKinds.LINE,
      file: "src/c.ts",
      side: DiffSides.NEW,
      startSide: DiffSides.OLD,
      startLine: 10,
      endLine: 12,
    },
    body,
  );
}

async function seedFileDraft(
  handle: AppDatabase,
  briefId: BriefRowId,
  body = "on the file",
): Promise<void> {
  await writeDraft(
    handle,
    briefId,
    { kind: CommentAnchorKinds.FILE, file: "src/app.ts" },
    body,
  );
}

function makeSessionPath(suffix: string): string {
  return `/api/repos/${REPO_ID}/pulls/${PR_NUMBER}/session${suffix}?base=${BASE_SHA}&head=${COMMIT_ID}`;
}

/** The two operations the attention list names, over HTTP. */
async function reanchorDraft(
  app: ApiApp,
  cookie: string,
  draftId: string,
): Promise<Response> {
  return await app.request(makeSessionPath(`/comments/${draftId}/anchor`), {
    method: "PUT",
    headers: {
      ...SAME_ORIGIN_HEADERS,
      "content-type": "application/json",
      cookie: `__Host-mergebrief_session=${cookie}`,
    },
    body: JSON.stringify({
      filePath: "src/c.ts",
      side: "new",
      startLine: 5,
      endLine: 5,
    }),
  });
}

async function deleteDraft(
  app: ApiApp,
  cookie: string,
  draftId: string,
): Promise<Response> {
  return await app.request(makeSessionPath(`/comments/${draftId}`), {
    method: "DELETE",
    headers: {
      ...SAME_ORIGIN_HEADERS,
      cookie: `__Host-mergebrief_session=${cookie}`,
    },
  });
}

async function readSubmitAuditCount(harness: SharedPglite): Promise<number> {
  const rows = await harness.raw(
    // The choke point records every submit attempt; a SUCCESSFUL submit is
    // the one this suite counts.
    "select count(*)::int as n from audit_log where operation = 'confirm-review' and outcome = 'ok'",
  );
  const n = rows[0]?.["n"];
  if (typeof n !== "number") {
    throw new Error("unexpected count result");
  }
  return n;
}

// ---------------------------------------------------------------------------
// Suite.
// ---------------------------------------------------------------------------

describe("POST /api/repos/:repoId/pulls/:prNumber/review", () => {
  const harness = registerSharedPglite();
  let app: ApiApp;
  let kp: KeyProvider;
  let fake: FakeGitHub;

  /** An app whose reviewer repo clients answer `overrides` first. */
  function buildOverriddenApp(overrides: RepoClientOverrides): ApiApp {
    return createApp({
      logger: testLogger(),
      handle: harness.handle,
      webhookSecret: SECRET,
      auth: buildOverriddenAuthDeps(kp, fake, overrides),
      ...buildFakeInstallationDeps(fake),
    });
  }

  /** A capture-logging app over the same harness, for the post-write logs. */
  function buildCaptureApp(
    capture: ReturnType<typeof testLogging>,
    handle: AppDatabase = harness.handle,
  ): ApiApp {
    return createApp({
      logger: capture.logger,
      handle,
      webhookSecret: SECRET,
      auth: buildFakeAuthDeps(kp, fake),
      ...buildFakeInstallationDeps(fake),
    });
  }

  beforeEach(() => {
    kp = createKeyProvider();
    fake = makeFakeGitHub(REVIEWER);
    app = createApp({
      logger: testLogger(),
      handle: harness.handle,
      webhookSecret: SECRET,
      auth: buildFakeAuthDeps(kp, fake),
      ...buildFakeInstallationDeps(fake),
    });
  });

  /** A refused outcome stops at the parse, past the gate that caches its pass. */
  async function cacheGatePass(cookie: string): Promise<void> {
    const refused = await postSubmit(app, cookie, { outcome: "ship-it" });
    expect(refused.status).toBe(400);
  }

  async function readClaims(): Promise<unknown[]> {
    const rows = await harness.raw(
      "select publish_claim from review_draft_comment order by id",
    );
    return rows.map((row) => row["publish_claim"]);
  }

  async function editDraft(cookie: string, draftId: string) {
    return app.request(makeSessionPath(`/comments/${draftId}`), {
      method: "PATCH",
      headers: {
        ...SAME_ORIGIN_HEADERS,
        "content-type": "application/json",
        cookie: `__Host-mergebrief_session=${cookie}`,
      },
      body: JSON.stringify({ body: "edited" }),
    });
  }

  async function readFirstDraftId(): Promise<string> {
    const rows = await harness.raw(
      "select id from review_draft_comment order by id",
    );
    return String(rows[0]?.["id"]);
  }

  it("checks shared history access once per request even after revocation", async () => {
    arrangeFakeGate(fake, { repoId: REPO_ID });
    arrangeGitHub(fake);
    await seedPullRequest(harness.handle);
    const { cookie } = await seedSignIn(harness.handle, kp);
    await seedSessionDrafts(harness.handle, []);
    const read = () =>
      app.request(HISTORY_PATH, {
        headers: { cookie: `__Host-mergebrief_session=${cookie}` },
      });
    expect((await read()).status).toBe(200);
    expect(countCalls(fake, "fetchRepositoryById")).toBe(1);
    fake.failOn("fetchRepositoryById", FakeFailures.FORBIDDEN);
    expect((await read()).status).toBe(404);
    expect(countCalls(fake, "fetchRepositoryById")).toBe(2);
  });

  it("rejects a preview from another signed-in tab before reading drafts", async () => {
    arrangeFakeGate(fake, { repoId: REPO_ID });
    arrangeGitHub(fake);
    await seedPullRequest(harness.handle);
    const { cookie } = await seedSignIn(harness.handle, kp);
    await seedSessionDrafts(harness.handle, []);
    const result = await postReview(
      app,
      cookie,
      makeValidBody(),
      PREVIEW_PATH,
      "9000",
    );
    expect(result.status).toBe(404);
    expect(await harness.raw("select id from review_attempt")).toEqual([]);
  });

  it("previews words, destinations and counts without publishing", async () => {
    arrangeFakeGate(fake, { repoId: REPO_ID });
    arrangeGitHub(fake);
    await seedPullRequest(harness.handle);
    const { cookie } = await seedSignIn(harness.handle, kp);
    const briefId = await seedSessionDrafts(harness.handle, []);
    await seedTwoSideDraft(harness.handle, briefId);
    const result = await postReview(
      app,
      cookie,
      { ...makeValidBody(), includeReceipt: true },
      PREVIEW_PATH,
    );
    expect(result.status).toBe(200);
    expect(result.headers.get("cache-control")).toBe("no-store");
    expect(await result.json()).toEqual({
      previewId: expect.any(String),
      account: "octocat",
      head: COMMIT_ID,
      outcome: "request-changes",
      body: "overall verdict\n\n---\n\nSubmitted with MergeBrief: 0/2 chunks read · 0 flags addressed · 0 dismissed · 2 open · 1 comment",
      comments: [
        {
          filePath: "src/c.ts",
          startSide: "old",
          side: "new",
          startLine: 10,
          endLine: 12,
          body: "crosses sides",
        },
      ],
      fallbackBody: expect.stringContaining("src/c.ts:LEFT 10-RIGHT 12"),
    });
    expect(countCalls(fake, "createPullRequestReview")).toBe(0);
    const legacy = await postReview(app, cookie, makeValidBody());
    expect(legacy.status).toBe(409);
    expect(legacy.headers.get("link")).toContain("review/preview");
    expect(countCalls(fake, "createPullRequestReview")).toBe(0);
  });

  it("replays an empty review after restart and shares it once", async () => {
    arrangeFakeGate(fake, { repoId: REPO_ID });
    arrangeGitHub(fake);
    await seedPullRequest(harness.handle);
    const { cookie } = await seedSignIn(harness.handle, kp);
    await seedSessionDrafts(harness.handle, []);
    const preview = await postReview(
      app,
      cookie,
      { outcome: "approve" },
      PREVIEW_PATH,
    );
    const { previewId } = (await preview.json()) as PreviewReviewResponse;
    const confirm = await postReview(app, cookie, { previewId }, CONFIRM_PATH);
    expect(confirm.status).toBe(201);
    const reviewId = await readReviewId(confirm);
    const restarted = buildCaptureApp(testLogging());
    const replay = await postReview(
      restarted,
      cookie,
      { previewId },
      CONFIRM_PATH,
    );
    expect(await readReviewId(replay)).toBe(reviewId);
    expect(countCalls(fake, "submitPullRequestReview")).toBe(1);

    const author = await seedSignIn(harness.handle, kp, {
      reviewer: { id: brandReviewerId(908n), login: "author" },
    });
    const history = await restarted.request(HISTORY_PATH, {
      headers: { cookie: `__Host-mergebrief_session=${author.cookie}` },
    });
    expect(history.headers.get("cache-control")).toBe("no-store");
    expect(await history.json()).toEqual({
      reviews: [
        {
          reviewId,
          head: COMMIT_ID,
          account: "octocat",
          outcome: "approve",
          body: "Submitted with MergeBrief",
          comments: [],
        },
      ],
    });
  });

  it("fences a crashed sender before accepting a fresh preview", async () => {
    arrangeFakeGate(fake, { repoId: REPO_ID });
    arrangeGitHub(fake);
    await seedPullRequest(harness.handle);
    const { cookie } = await seedSignIn(harness.handle, kp);
    const briefId = await seedSessionDrafts(harness.handle, ["preserve this"]);
    const key = { briefId, reviewerId: REVIEWER, account: "octocat" };
    const preview = await postReview(
      app,
      cookie,
      makeValidBody(),
      PREVIEW_PATH,
    );
    const { previewId } = (await preview.json()) as PreviewReviewResponse;
    const attempts = createReviewAttempts(harness.handle, CTX);
    const reserved = await attempts.claim(key, previewId);
    if (!reserved.ok || !("claim" in reserved.value)) {
      throw new Error("missing reservation");
    }
    const { claim } = reserved.value.claim;
    const restarted = buildCaptureApp(testLogging());
    const fresh = () =>
      postReview(restarted, cookie, makeValidBody(), PREVIEW_PATH);
    expect((await fresh()).status).toBe(409);
    await harness.raw(
      "update review_attempt set created_at = now() - interval '1 hour'",
    );
    const next = await fresh();
    expect(next.status).toBe(200);
    expect(await next.json()).toMatchObject({
      comments: [{ body: "preserve this" }],
    });
    expect(
      await attempts.pending(key, claim, {
        reviewId: 9n,
        reviewNodeId: "late",
        comments: "[]",
      }),
    ).toBe(false);
    expect(countCalls(fake, "createPullRequestReview")).toBe(0);
  });

  /** Leaves a confirmed submit dead, its first of two comments attached. */
  async function abandonHalfAttached(cookie: string): Promise<string> {
    let attached = 0;
    let stop: () => void = () => undefined;
    const stopped = new Promise<void>((resolve) => {
      stop = resolve;
    });
    const dying = buildOverriddenApp((client) => ({
      async addPullRequestReviewThread(input) {
        attached += 1;
        if (attached === 1) {
          return client.addPullRequestReviewThread(input);
        }
        stop();
        return new Promise(() => undefined);
      },
    }));
    const preview = await postReview(
      dying,
      cookie,
      makeValidBody(),
      PREVIEW_PATH,
    );
    const { previewId } = (await preview.json()) as PreviewReviewResponse;
    void postReview(dying, cookie, { previewId }, CONFIRM_PATH);
    await stopped;
    return previewId;
  }

  /** The reviewer submits on GitHub the review a dead submit left there. */
  async function submitLeftOpen(body = ""): Promise<void> {
    const github = bindProbeClient(fake);
    const left = await github.findPendingPullRequestReview(PR_NUMBER);
    if (!left.ok || left.value === undefined) {
      throw new Error("no review left on GitHub");
    }
    await github.submitPullRequestReview({
      reviewNodeId: left.value.reviewNodeId,
      event: ReviewEvents.COMMENT,
      body,
    });
  }

  /** The reviewer discards on GitHub the review a submit left there. */
  async function discardLeftOpen(): Promise<void> {
    const github = bindProbeClient(fake);
    const left = await github.findPendingPullRequestReview(PR_NUMBER);
    expect.assert(left.ok && left.value);
    const { reviewId } = left.value;
    await github.deletePendingPullRequestReview({
      prNumber: PR_NUMBER,
      reviewId,
    });
  }

  async function expireLeases(): Promise<void> {
    await harness.raw(
      "update review_attempt set created_at = now() - interval '1 hour'",
    );
  }

  it("leaves the review of a dead submit for the reviewer to finish", async () => {
    arrangeFakeGate(fake, { repoId: REPO_ID });
    arrangeGitHub(fake);
    await seedPullRequest(harness.handle);
    const { cookie } = await seedSignIn(harness.handle, kp);
    await seedSessionDrafts(harness.handle);
    const previewId = await abandonHalfAttached(cookie);

    const early = await postReview(app, cookie, { previewId }, CONFIRM_PATH);
    expect(await readWireCode(early)).toBe("review-delivery-unconfirmed");
    await expireLeases();

    const checks = [
      await postReview(app, cookie, { previewId }, CONFIRM_PATH),
      await postReview(app, cookie, makeValidBody(), PREVIEW_PATH),
    ];
    for (const check of checks) {
      expect(await readWireCode(check)).toBe("pending-review-held");
    }
    expect(countCalls(fake, "deletePendingPullRequestReview")).toBe(0);

    await discardLeftOpen();
    const again = await postSubmit(app, cookie, makeValidBody());
    expect(again.status).toBe(201);
    expect(countCalls(fake, "submitPullRequestReview")).toBe(1);
  });

  it("frees the drafts of a dead submit once its review is discarded", async () => {
    arrangeFakeGate(fake, { repoId: REPO_ID });
    arrangeGitHub(fake);
    await seedPullRequest(harness.handle);
    const { cookie } = await seedSignIn(harness.handle, kp);
    await seedSessionDrafts(harness.handle);
    const previewId = await abandonHalfAttached(cookie);
    await expireLeases();
    await discardLeftOpen();

    const res = await postReview(app, cookie, { previewId }, CONFIRM_PATH);

    expect(await readWireCode(res)).toBe("review-not-delivered");
    expect(await readClaims()).toEqual([null, null]);
  });

  it("keeps unposted drafts when the reviewer finished a dead submit", async () => {
    arrangeFakeGate(fake, { repoId: REPO_ID });
    arrangeGitHub(fake);
    await seedPullRequest(harness.handle);
    const { cookie } = await seedSignIn(harness.handle, kp);
    await seedSessionDrafts(harness.handle);
    await abandonHalfAttached(cookie);
    await expireLeases();
    await submitLeftOpen();

    const told = await postReview(app, cookie, makeValidBody(), PREVIEW_PATH);
    expect(await readWireCode(told)).toBe("review-already-delivered");
    expect(await readDraftStatuses(harness)).toEqual(["submitted", "draft"]);
    expect(await readClaims()).toEqual([null, null]);

    const next = await postReview(app, cookie, makeValidBody(), PREVIEW_PATH);
    expect(await next.json()).toMatchObject({
      comments: [{ body: "multi-line note" }],
    });
  });

  describe("right after a submit left its review on GitHub", () => {
    /** The first of two comments attached, and the review not deletable. */
    async function leaveReviewOpen() {
      arrangeFakeGate(fake, { repoId: REPO_ID });
      arrangeGitHub(fake);
      await seedPullRequest(harness.handle);
      const { cookie } = await seedSignIn(harness.handle, kp);
      await seedSessionDrafts(harness.handle);
      let attached = 0;
      const failing = buildOverriddenApp((client) => ({
        async addPullRequestReviewThread(input) {
          attached += 1;
          return attached === 1
            ? client.addPullRequestReviewThread(input)
            : { ok: false, error: LOST_ANSWER };
        },
        async deletePendingPullRequestReview() {
          return { ok: false, error: LOST_ANSWER };
        },
      }));
      const previewed = await postReview(
        failing,
        cookie,
        makeValidBody(),
        PREVIEW_PATH,
      );
      const preview = (await previewed.json()) as PreviewReviewResponse;
      const { previewId } = preview;
      const sent = await postReview(
        failing,
        cookie,
        { previewId },
        CONFIRM_PATH,
      );
      expect(await readWireCode(sent)).toBe("review-delivery-unconfirmed");
      return { cookie, preview };
    }

    it("sends the reviewer to GitHub to finish it", async () => {
      const { cookie } = await leaveReviewOpen();

      const told = await postReview(app, cookie, makeValidBody(), PREVIEW_PATH);

      expect(await readWireCode(told)).toBe("pending-review-held");
      expect(await readClaims()).not.toContain(null);
    });

    it("frees the drafts once the reviewer discards it", async () => {
      const { cookie } = await leaveReviewOpen();
      await discardLeftOpen();

      const again = await postSubmit(app, cookie, makeValidBody());

      expect(again.status).toBe(201);
    });

    it.each([
      { words: "no words", readBody: () => "" },
      {
        words: "the previewed words",
        readBody: (preview: PreviewReviewResponse) => preview.body,
      },
    ])(
      "keeps the drafts it does not hold once submitted with $words",
      async ({ readBody }) => {
        const { cookie, preview } = await leaveReviewOpen();
        await submitLeftOpen(readBody(preview));

        const told = await postReview(
          app,
          cookie,
          makeValidBody(),
          PREVIEW_PATH,
        );

        expect(await readWireCode(told)).toBe("review-already-delivered");
        const statuses = await readDraftStatuses(harness);
        expect(statuses).toEqual(["submitted", "draft"]);
        expect(await readClaims()).toEqual([null, null]);
      },
    );
  });

  it("keeps the unposted one of two drafts with the same words", async () => {
    arrangeFakeGate(fake, { repoId: REPO_ID });
    arrangeGitHub(fake);
    await seedPullRequest(harness.handle);
    const { cookie } = await seedSignIn(harness.handle, kp);
    await seedSessionDrafts(harness.handle);
    await harness.raw(
      "update review_draft_comment set body = 'Rename this.', file_path = (select min(file_path) from review_draft_comment)",
    );
    await abandonHalfAttached(cookie);
    await expireLeases();
    await submitLeftOpen();

    const told = await postReview(app, cookie, makeValidBody(), PREVIEW_PATH);
    expect(await readWireCode(told)).toBe("review-already-delivered");
    expect(await readDraftStatuses(harness)).toEqual(["submitted", "draft"]);
  });

  it("refuses a new preview of a review whose answer never arrived", async () => {
    arrangeFakeGate(fake, { repoId: REPO_ID });
    arrangeGitHub(fake);
    await seedPullRequest(harness.handle);
    const { cookie } = await seedSignIn(harness.handle, kp);
    await seedSessionDrafts(harness.handle, []);
    const preview = await postReview(
      app,
      cookie,
      makeValidBody(),
      PREVIEW_PATH,
    );
    const { previewId } = (await preview.json()) as PreviewReviewResponse;
    await postReview(app, cookie, { previewId }, CONFIRM_PATH);

    const again = await postReview(
      app,
      cookie,
      { ...makeValidBody(), unconfirmedPreviewId: previewId },
      PREVIEW_PATH,
    );

    expect(again.status).toBe(409);
    expect(await readWireCode(again)).toBe("review-already-delivered");
  });

  it("previews again when the unconfirmed review was never sent", async () => {
    arrangeFakeGate(fake, { repoId: REPO_ID });
    arrangeGitHub(fake);
    await seedPullRequest(harness.handle);
    const { cookie } = await seedSignIn(harness.handle, kp);
    await seedSessionDrafts(harness.handle, []);
    const preview = await postReview(
      app,
      cookie,
      makeValidBody(),
      PREVIEW_PATH,
    );
    const { previewId } = (await preview.json()) as PreviewReviewResponse;

    const again = await postReview(
      app,
      cookie,
      { ...makeValidBody(), unconfirmedPreviewId: previewId },
      PREVIEW_PATH,
    );

    expect(again.status).toBe(200);
    const late = await postReview(app, cookie, { previewId }, CONFIRM_PATH);
    expect(late.status).toBe(409);
    expect(countCalls(fake, "createPullRequestReview")).toBe(0);
  });

  it("keeps lost delivery private until only its owner confirms it", async () => {
    arrangeFakeGate(fake, { repoId: REPO_ID });
    arrangeGitHub(fake);
    await seedPullRequest(harness.handle);
    const { cookie } = await seedSignIn(harness.handle, kp);
    await seedSessionDrafts(harness.handle, []);
    const uncertain = buildOverriddenApp((client) => ({
      async submitPullRequestReview(input) {
        await client.submitPullRequestReview(input);
        return { ok: false, error: LOST_ANSWER };
      },
      async listReviewsByAuthor() {
        return { ok: false, error: LOST_ANSWER };
      },
    }));
    const preview = await postReview(
      uncertain,
      cookie,
      makeValidBody(),
      PREVIEW_PATH,
    );
    const { previewId } = (await preview.json()) as PreviewReviewResponse;
    const lost = await postReview(
      uncertain,
      cookie,
      { previewId },
      CONFIRM_PATH,
    );
    expect(lost.status).toBe(502);
    expect(await readWireCode(lost)).toBe("review-delivery-unconfirmed");
    const statusPath = SUBMIT_PATH.replace(
      "/review?",
      `/review/attempts/${previewId}?`,
    );
    const headers = {
      [EXPECTED_VIEWER_HEADER]: String(REVIEWER_ID),
      cookie: `__Host-mergebrief_session=${cookie}`,
    };
    const status = await app.request(statusPath, { headers });
    expect(status.status).toBe(200);
    expect(await status.json()).toEqual({
      previewId,
      reviewId: expect.any(Number),
      confirmed: false,
      deliveryUncertain: true,
      requiresNewPreview: false,
    });
    const other = await seedSignIn(harness.handle, kp, {
      reviewer: { id: brandReviewerId(87n), login: "other" },
    });
    const denied = await app.request(statusPath, {
      headers: {
        [EXPECTED_VIEWER_HEADER]: "87",
        cookie: `__Host-mergebrief_session=${other.cookie}`,
      },
    });
    expect(denied.status).toBe(404);
    const history = await app.request(HISTORY_PATH, { headers });
    expect(await history.json()).toEqual({ reviews: [] });
    const retry = await postReview(app, cookie, makeValidBody(), PREVIEW_PATH);
    expect(retry.status).toBe(409);
    expect(await readWireCode(retry)).toBe("review-already-delivered");
    const repaired = await postReview(app, cookie, { previewId }, CONFIRM_PATH);
    expect(repaired.status).toBe(201);
    expect(countCalls(fake, "submitPullRequestReview")).toBe(1);
    const settled = await app.request(statusPath, { headers });
    expect(await settled.json()).toMatchObject({
      confirmed: true,
      deliveryUncertain: false,
    });
  });

  it("counts overlapping decisions and omits private evidence", async () => {
    arrangeFakeGate(fake, { repoId: REPO_ID });
    arrangeGitHub(fake);
    await seedPullRequest(harness.handle);
    const { cookie } = await seedSignIn(harness.handle, kp);
    const briefId = await seedSessionDrafts(harness.handle, []);
    const sessions = createTenantRepository(harness.handle, CTX).reviewSessions;
    const key = { reviewerId: REVIEWER, briefId };
    const region = { filePath: "src/app.ts", regionStart: 10, regionEnd: 12 };
    await sessions.setChunkRead(key, { chunkId: "c1", read: true });
    await sessions.decideRisks(key, [
      {
        ...region,
        attribute: "no-tests",
        decision: DispositionDecisions.DISMISSED,
        reason: "private dismissal",
      },
      {
        ...region,
        attribute: "no-error-path",
        decision: DispositionDecisions.ADDRESSED,
        evidence: {
          kind: DispositionEvidenceKinds.MANUAL_NOTE,
          ref: "private finding",
        },
      },
    ]);
    const res = await postSubmit(app, cookie, {
      outcome: "approve",
      includeReceipt: true,
    });
    expect(res.status).toBe(201);
    expect(readSubmitBody(fake)).toBe(
      "Submitted with MergeBrief: 1/2 chunks read · 1 flag addressed · 1 dismissed · 0 open · 0 comments",
    );
    const next = await postReview(
      app,
      cookie,
      { outcome: "approve" },
      PREVIEW_PATH,
    );
    const preview = (await next.json()) as PreviewReviewResponse;
    expect(preview.body).toBe("Submitted with MergeBrief");
  });

  it("requires a fresh preview after an edit, a new draft or a mark", async () => {
    arrangeFakeGate(fake, { repoId: REPO_ID });
    arrangeGitHub(fake);
    await seedPullRequest(harness.handle);
    const { cookie } = await seedSignIn(harness.handle, kp);
    const briefId = await seedSessionDrafts(harness.handle);
    const sessions = createTenantRepository(harness.handle, CTX).reviewSessions;
    const key = { briefId, reviewerId: REVIEWER };
    async function previewCurrent() {
      const result = await postReview(
        app,
        cookie,
        makeValidBody(),
        PREVIEW_PATH,
      );
      const { previewId } = (await result.json()) as PreviewReviewResponse;
      return { previewId };
    }
    const original = await previewCurrent();
    await editDraft(cookie, await readFirstDraftId());
    const edited = await postReview(app, cookie, original, CONFIRM_PATH);
    expect(await readWireCode(edited)).toBe("review-preview-expired");
    const statusPath = SUBMIT_PATH.replace(
      "/review?",
      `/review/attempts/${original.previewId}?`,
    );
    const headers = {
      [EXPECTED_VIEWER_HEADER]: String(REVIEWER_ID),
      cookie: `__Host-mergebrief_session=${cookie}`,
    };
    const status = await app.request(statusPath, { headers });
    expect(await status.json()).toMatchObject({ requiresNewPreview: true });
    const beforeDraft = await previewCurrent();
    await seedFileDraft(harness.handle, briefId);
    const added = await postReview(app, cookie, beforeDraft, CONFIRM_PATH);
    expect(added.status).toBe(409);
    const beforeMark = await previewCurrent();
    await sessions.setChunkRead(key, { chunkId: "c1", read: true });
    const marked = await postReview(app, cookie, beforeMark, CONFIRM_PATH);
    expect(marked.status).toBe(409);
    expect(countCalls(fake, "createPullRequestReview")).toBe(0);
  });

  it("says a preview expired, not that the pull request changed", async () => {
    arrangeFakeGate(fake, { repoId: REPO_ID });
    arrangeGitHub(fake);
    await seedPullRequest(harness.handle);
    const { cookie } = await seedSignIn(harness.handle, kp);
    await seedSessionDrafts(harness.handle);
    const previewIds: string[] = [];
    for (const body of [makeValidBody(), makeValidBody()]) {
      const preview = await postReview(app, cookie, body, PREVIEW_PATH);
      const { previewId } = (await preview.json()) as PreviewReviewResponse;
      previewIds.push(previewId);
    }
    await expireLeases();

    // The second preview replaced the first, and then ran out of time.
    for (const previewId of previewIds) {
      const res = await postReview(app, cookie, { previewId }, CONFIRM_PATH);
      expect(res.status).toBe(409);
      expect(await readWireCode(res)).toBe("review-preview-expired");
    }
    const again = await postSubmit(app, cookie, makeValidBody());
    expect(again.status).toBe(201);
  });

  it("requires external-write even for a valid private token preview", async () => {
    arrangeFakeGate(fake, { repoId: REPO_ID });
    arrangeGitHub(fake);
    await seedPullRequest(harness.handle);
    await seedSessionDrafts(harness.handle, []);
    const token = await seedApiToken(
      harness.handle,
      kp,
      AccessLevels.PRIVATE_WRITE,
    );
    const headers = {
      authorization: `Bearer ${token}`,
      "content-type": "application/json",
    };
    const preview = await app.request(PREVIEW_PATH, {
      method: "POST",
      headers,
      body: JSON.stringify(makeValidBody()),
    });
    expect(preview.status).toBe(200);
    const { previewId } = (await preview.json()) as PreviewReviewResponse;
    const confirm = await app.request(CONFIRM_PATH, {
      method: "POST",
      headers,
      body: JSON.stringify({ previewId }),
    });
    expect(confirm.status).toBe(403);
    expect(await readWireCode(confirm)).toBe("scope-exceeded");
    expect(countCalls(fake, "createPullRequestReview")).toBe(0);
  });

  it("refuses a self-approval and a retarget at an unchanged head", async () => {
    arrangeFakeGate(fake, { repoId: REPO_ID });
    arrangeGitHub(fake);
    await seedPullRequest(harness.handle);
    await seedSessionDrafts(harness.handle, []);
    const { cookie } = await seedSignIn(harness.handle, kp);
    const info = {
      ...makeFakePullRequestInfo({ repoId: REPO_ID }),
      headSha: COMMIT_ID,
      baseSha: BASE_SHA,
    };
    arrangeFakePullRequest(fake, { repoId: REPO_ID, info });
    const self = await postSubmit(app, cookie, { outcome: "approve" });
    expect(self.status).toBe(400);
    arrangeFakePullRequest(fake, {
      repoId: REPO_ID,
      info: { ...info, authorLogin: "author", baseSha: "a".repeat(40) },
    });
    const stale = await postSubmit(app, cookie, makeValidBody());
    expect(stale.status).toBe(409);
    expect(countCalls(fake, "createPullRequestReview")).toBe(0);
  });

  it("submits on the reviewed revision after new commits arrive", async () => {
    arrangeFakeGate(fake, { repoId: REPO_ID });
    arrangeGitHub(fake);
    await seedPullRequest(harness.handle);
    await seedSessionDrafts(harness.handle, []);
    const { cookie } = await seedSignIn(harness.handle, kp);
    arrangeFakePullRequest(fake, {
      repoId: REPO_ID,
      info: {
        ...makeFakePullRequestInfo({ repoId: REPO_ID }),
        authorLogin: "author",
        headSha: "e".repeat(40),
        baseSha: "a".repeat(40),
      },
    });

    const res = await postSubmit(app, cookie, makeValidBody());
    expect(res.status).toBe(201);
    const [created] = fake.listCalls("createPullRequestReview");
    expect(created?.input).toMatchObject({ commitId: COMMIT_ID });
  });

  it("400s invalid or absent outcomes and non-JSON bodies", async () => {
    arrangeFakeGate(fake, { repoId: REPO_ID });
    arrangeGitHub(fake);
    await seedPullRequest(harness.handle);
    const { cookie } = await seedSignIn(harness.handle, kp);
    await seedSessionDrafts(harness.handle);

    for (const bad of [{ outcome: "ship-it" }, { body: "no outcome" }, {}]) {
      const res = await postSubmit(app, cookie, bad);
      expect(res.status).toBe(400);
      expect(res.headers.get("cache-control")).toBe("no-store");
    }
    expect(listCallsPastGate(fake)).toEqual([]);
  });

  it.each([undefined, "", "  "])(
    "requests changes with a %j comment",
    async (words) => {
      arrangeFakeGate(fake, { repoId: REPO_ID });
      arrangeGitHub(fake);
      await seedPullRequest(harness.handle);
      const { cookie } = await seedSignIn(harness.handle, kp);
      await seedSessionDrafts(harness.handle);

      const res = await postSubmit(app, cookie, {
        outcome: "request-changes",
        body: words,
      });

      expect(res.status).toBe(201);
      expect(readSubmitBody(fake)).toBe("Submitted with MergeBrief");
    },
  );

  it("400s drafts exceeding the fold budget without calling GitHub", async () => {
    // Every accepted submit must be representable by the degradation fold:
    // individually-valid drafts whose FOLDED body would exceed GitHub's cap
    // are rejected deterministically before any upstream side effect.
    arrangeFakeGate(fake, { repoId: REPO_ID });
    arrangeGitHub(fake);
    await seedPullRequest(harness.handle);
    const { cookie } = await seedSignIn(harness.handle, kp);
    await seedSessionDrafts(harness.handle, [
      "x".repeat(40_000),
      "y".repeat(40_000),
    ]);
    const res = await postSubmit(app, cookie, { outcome: "comment" });
    expect(res.status).toBe(400);
    expect(listCallsPastGate(fake)).toEqual([]);
  });

  it("409s orphaned drafts without calling GitHub", async () => {
    arrangeFakeGate(fake, { repoId: REPO_ID });
    arrangeGitHub(fake);
    await seedPullRequest(harness.handle);
    const { cookie } = await seedSignIn(harness.handle, kp);
    const briefId = await seedSessionDrafts(harness.handle);
    await seedCarriedDraft(harness.handle, briefId, AnchorStatuses.ORPHANED);

    const res = await postSubmit(app, cookie, makeValidBody());
    expect(res.status).toBe(409);
    expect(await readWireCode(res)).toBe("draft-anchor-orphaned");
    expect(res.headers.get("cache-control")).toBe("no-store");
    // Refused before the mutating write's fresh re-resolve, and long before
    // the pending review: the gate's own pass is the only upstream call.
    expect(listCallsPastGate(fake)).toEqual([]);
    // Nothing is deleted for the reviewer: every draft is still held.
    expect(await readDraftStatuses(harness)).toEqual([
      "draft",
      "draft",
      "draft",
    ]);
  });

  it("posts moved anchors at their carried coordinates", async () => {
    arrangeFakeGate(fake, { repoId: REPO_ID });
    arrangeGitHub(fake);
    await seedPullRequest(harness.handle);
    const { cookie } = await seedSignIn(harness.handle, kp);
    const briefId = await seedSessionDrafts(harness.handle);
    await seedCarriedDraft(
      harness.handle,
      briefId,
      AnchorStatuses.MOVED,
      "moved note",
    );

    const res = await postSubmit(app, cookie, makeValidBody());
    expect(res.status).toBe(201);
    expect(countCalls(fake, "createPullRequestReview")).toBe(1);
    expect(listThreadBodies(fake)).toEqual([
      "anchored note",
      "multi-line note",
      "moved note",
    ]);
    expect(listThreadInputs(fake)[2]).toMatchObject({
      path: "src/c.ts",
      line: 40,
      side: "RIGHT",
    });
  });

  it("re-anchoring the orphaned draft clears the refusal", async () => {
    arrangeFakeGate(fake, { repoId: REPO_ID });
    arrangeGitHub(fake);
    await seedPullRequest(harness.handle);
    const { cookie } = await seedSignIn(harness.handle, kp);
    const briefId = await seedSessionDrafts(harness.handle);
    const draftId = await seedCarriedDraft(
      harness.handle,
      briefId,
      AnchorStatuses.ORPHANED,
    );
    expect((await postSubmit(app, cookie, makeValidBody())).status).toBe(409);

    expect((await reanchorDraft(app, cookie, draftId)).status).toBe(204);

    const res = await postSubmit(app, cookie, makeValidBody());
    expect(res.status).toBe(201);
    expect(countCalls(fake, "createPullRequestReview")).toBe(1);
    // Re-placed, then published, the draft the reviewer wrote still lands.
    expect(await readDraftStatuses(harness)).toEqual([
      "submitted",
      "submitted",
      "submitted",
    ]);
  });

  it("deleting the orphaned draft clears the refusal", async () => {
    arrangeFakeGate(fake, { repoId: REPO_ID });
    arrangeGitHub(fake);
    await seedPullRequest(harness.handle);
    const { cookie } = await seedSignIn(harness.handle, kp);
    const briefId = await seedSessionDrafts(harness.handle);
    const draftId = await seedCarriedDraft(
      harness.handle,
      briefId,
      AnchorStatuses.ORPHANED,
    );
    expect((await postSubmit(app, cookie, makeValidBody())).status).toBe(409);

    expect((await deleteDraft(app, cookie, draftId)).status).toBe(204);

    const res = await postSubmit(app, cookie, makeValidBody());
    expect(res.status).toBe(201);
    expect(countCalls(fake, "createPullRequestReview")).toBe(1);
    expect(await readDraftStatuses(harness)).toEqual([
      "submitted",
      "submitted",
    ]);
  });

  it("404 when the PR row does not exist in the tenant", async () => {
    arrangeFakeGate(fake, { repoId: REPO_ID });
    arrangeGitHub(fake);
    const { cookie } = await seedSignIn(harness.handle, kp);
    const res = await postSubmit(app, cookie, makeValidBody());
    expect(res.status).toBe(404);
    expect(listCallsPastGate(fake)).toEqual([]);
  });

  it("opens a pending review, threads every draft, then submits", async () => {
    arrangeFakeGate(fake, { repoId: REPO_ID });
    arrangeGitHub(fake);
    await seedPullRequest(harness.handle);
    const { cookie } = await seedSignIn(harness.handle, kp);
    await seedSessionDrafts(harness.handle);
    const lookups = spyPullRequestLookups(harness);

    const res = await postSubmit(app, cookie, makeValidBody());
    expect(res.status).toBe(201);
    expect(res.headers.get("cache-control")).toBe("no-store");
    const reviewId = await readReviewId(res.clone());
    expect(await res.json()).toEqual({
      reviewId,
      commentsDegraded: false,
      commentsFolded: 0,
      commentsTotal: 2,
    });
    expect(lookups.count()).toBe(2);

    // Exactly ONE per-repo gate ran, plus the route's own FRESH re-resolve
    // for the mutating write: one read each, no more.
    const freshReads = listCallsPastGate(fake).filter(
      (call) => call.operation === "fetchRepositoryById",
    );
    expect(freshReads).toHaveLength(1);
    const created = fake.listCalls("createPullRequestReview");
    expect(created.map((call) => call.input)).toEqual([
      {
        owner: "octo",
        repo: "hello",
        prNumber: PR_NUMBER,
        commitId: COMMIT_ID,
      },
    ]);

    const reviewNodeId = readSubmittedNodeId(fake);
    expect(listThreadInputs(fake)).toEqual([
      {
        reviewNodeId,
        subjectType: "line",
        path: "src/a.ts",
        body: "anchored note",
        line: 12,
        side: "RIGHT",
      },
      {
        reviewNodeId,
        subjectType: "line",
        path: "src/b.ts",
        body: "multi-line note",
        line: 30,
        side: "LEFT",
        startLine: 25,
        startSide: "LEFT",
      },
    ]);
    expect(listSubmitInputs(fake)).toEqual([
      {
        reviewNodeId,
        event: "REQUEST_CHANGES",
        body: "overall verdict\n\n---\n\nSubmitted with MergeBrief",
      },
    ]);
    expect(countCalls(fake, "deletePendingPullRequestReview")).toBe(0);
    // Every call, the pending-review writes included, rode the viewer alone.
    expect(new Set(listFakeCallTokens(fake))).toEqual(new Set([ACCESS_TOKEN]));
    expect(await readReviewPublished(fake, reviewId)).toBe(true);

    // Audit: one `submit` row. Checkpoint: NONE, the webhook is the only
    // checkpoint writer; the route must never write it.
    expect(await readSubmitAuditCount(harness)).toBe(1);
    const checkpoints = await harness.raw(
      "select count(*)::int as n from checkpoint",
    );
    expect(checkpoints[0]?.["n"]).toBe(0);
  });

  it("folds a rejected File thread while the line threads land", async () => {
    arrangeFakeGate(fake, { repoId: REPO_ID });
    arrangeGitHub(fake, { rejectedAnchorPaths: ["src/app.ts"] });
    await seedPullRequest(harness.handle);
    const { cookie } = await seedSignIn(harness.handle, kp);
    const briefId = await seedSessionDrafts(harness.handle);
    await seedFileDraft(harness.handle, briefId);

    const res = await postSubmit(app, cookie, makeValidBody());
    expect(res.status).toBe(201);
    expect(await res.json()).toEqual({
      reviewId: expect.any(Number),
      commentsDegraded: true,
      commentsFolded: 1,
      commentsTotal: 3,
    });

    expect(listThreadBodies(fake)).toEqual([
      "anchored note",
      "multi-line note",
      "on the file",
      "on the file",
    ]);
    const body = readSubmitBody(fake);
    expect(body).toContain("overall verdict");
    expect(body).toContain("---");
    expect(body).toContain(
      "1 of 3 comments could not be anchored to the diff and were folded into this review body:",
    );
    expect(body).toContain("**`src/app.ts`**");
    expect(body).not.toContain("src/app.ts:");
    expect(body).toContain("on the file");
    const headers = {
      [EXPECTED_VIEWER_HEADER]: String(REVIEWER_ID),
      cookie: `__Host-mergebrief_session=${cookie}`,
    };
    const history = await app.request(HISTORY_PATH, { headers });
    expect(await history.json()).toEqual({
      reviews: [
        {
          account: "octocat",
          head: COMMIT_ID,
          reviewId: expect.any(Number),
          outcome: "request-changes",
          body,
          comments: [
            {
              filePath: "src/a.ts",
              side: "new",
              startLine: 12,
              endLine: 12,
              body: "anchored note",
            },
            {
              filePath: "src/b.ts",
              side: "old",
              startLine: 25,
              endLine: 30,
              body: "multi-line note",
            },
          ],
        },
      ],
    });
    fake.failOn("fetchRepositoryById", FakeFailures.FORBIDDEN);
    const denied = await app.request(HISTORY_PATH, { headers });
    expect(denied.status).toBe(404);
    expect(countCalls(fake, "deletePendingPullRequestReview")).toBe(0);
    expect(await readDraftStatuses(harness)).toEqual([
      "submitted",
      "submitted",
      "submitted",
    ]);
  });

  it("folds a rejected two-side range with both sides spelled out", async () => {
    arrangeFakeGate(fake, { repoId: REPO_ID });
    arrangeGitHub(fake, { rejectedAnchorPaths: ["src/c.ts"] });
    await seedPullRequest(harness.handle);
    const { cookie } = await seedSignIn(harness.handle, kp);
    const briefId = await seedSessionDrafts(harness.handle, []);
    await seedTwoSideDraft(harness.handle, briefId);

    const res = await postSubmit(app, cookie, makeValidBody());
    expect(res.status).toBe(201);
    const body = readSubmitBody(fake);
    // Cross-side line numbers mean nothing without their sides.
    expect(body).toContain("src/c.ts:LEFT 10-RIGHT 12");
    expect(body).toContain("crosses sides");
  });

  it("sends only the signature on an approval without words", async () => {
    arrangeFakeGate(fake, { repoId: REPO_ID });
    arrangeGitHub(fake);
    await seedPullRequest(harness.handle);
    const { cookie } = await seedSignIn(harness.handle, kp);
    await seedSessionDrafts(harness.handle);

    const res = await postSubmit(app, cookie, { outcome: "approve" });
    expect(res.status).toBe(201);
    expect(listSubmitInputs(fake)).toEqual([
      {
        reviewNodeId: expect.any(String),
        event: "APPROVE",
        body: "Submitted with MergeBrief",
      },
    ]);
  });

  it("publishes exactly the held drafts and records the review id", async () => {
    arrangeFakeGate(fake, { repoId: REPO_ID });
    arrangeGitHub(fake);
    await seedPullRequest(harness.handle);
    const { cookie } = await seedSignIn(harness.handle, kp);
    const briefId = await seedSessionDrafts(harness.handle);
    // One draft is already on GitHub: it is not the submit's to post again.
    const sessions = createTenantRepository(harness.handle, CTX).reviewSessions;
    const key = { briefId, reviewerId: REVIEWER };
    const held = await sessions.listDrafts(key);
    const first = held.ok ? held.value[0] : undefined;
    if (first === undefined) {
      throw new Error("no draft to publish");
    }
    await sessions.recordPublishedDrafts(key, { draftIds: [first.id] });

    const res = await postSubmit(app, cookie, makeValidBody());
    expect(res.status).toBe(201);
    const reviewId = await readReviewId(res);
    expect(listThreadBodies(fake)).toEqual(["multi-line note"]);
    expect(await readDraftStatuses(harness)).toEqual([
      "submitted",
      "submitted",
    ]);
    const recorded = await harness.raw(
      "select github_review_id from review_submitted_review",
    );
    expect(recorded.map((row) => String(row["github_review_id"]))).toEqual([
      String(reviewId),
    ]);
  });

  it("keeps 201 and logs when post-commit bookkeeping fails", async () => {
    // The GitHub write is the commit point: a local failure after it must
    // never read as "nothing was submitted", which would invite a second
    // review. `audit.fail` is NOT this failure, it names an audit ROW that
    // would not persist, and raising it here alerts on the wrong thing.
    const capture = testLogging();
    const own = await openPerTestPglite();
    arrangeFakeGate(fake, { repoId: REPO_ID });
    arrangeGitHub(fake);
    await seedPullRequest(own.handle);
    const { cookie } = await seedSignIn(own.handle, kp);
    await seedSessionDrafts(own.handle);
    // Reads still work; only recording the review is refused.
    await own.raw(
      "alter table review_submitted_review add constraint no_record " +
        "check (github_review_id < 0)",
    );

    const res = await postSubmit(
      buildCaptureApp(capture, own.handle),
      cookie,
      makeValidBody(),
    );
    expect(res.status).toBe(201);
    const reviewId = await readReviewId(res);
    const line = capture
      .lines()
      .find((l) => l["msg"] === "session unrecorded after a submitted review");
    expect(line?.["level"]).toBe("error");
    expect(line?.["evt"]).toBeUndefined();
    expect(line?.["reviewId"]).toBe(String(reviewId));
    expect(line?.["err"]).toMatchObject({
      message: expect.stringContaining("review_submitted_review"),
    });
    expect(capture.lines().some((l) => l["evt"] === "audit.fail")).toBe(false);

    await own.raw(
      "alter table review_submitted_review drop constraint no_record",
    );
    const repaired = buildCaptureApp(capture, own.handle);
    const told = await postReview(
      repaired,
      cookie,
      makeValidBody(),
      PREVIEW_PATH,
    );
    expect(await readWireCode(told)).toBe("review-already-delivered");
    expect(await readDraftStatuses(own)).toEqual(["submitted", "submitted"]);
  });

  it("keeps the 201 and logs audit.fail when the audit row will not persist", async () => {
    // The emit is the router choke point's, so the line names the operation
    // by its descriptor id rather than the route's own bookkeeping.
    const capture = testLogging();
    const own = await openPerTestPglite();
    arrangeFakeGate(fake, { repoId: REPO_ID });
    arrangeGitHub(fake);
    await seedPullRequest(own.handle);
    const { cookie } = await seedSignIn(own.handle, kp);
    await seedSessionDrafts(own.handle);
    await own.raw("alter table audit_log rename to audit_log_poisoned");

    const res = await postSubmit(
      buildCaptureApp(capture, own.handle),
      cookie,
      makeValidBody(),
    );
    expect(res.status).toBe(201);
    const line = capture
      .lines()
      .find(
        (entry) =>
          entry["evt"] === "audit.fail" &&
          entry["operation"] === "confirm-review",
      );
    expect(line?.["level"]).toBe("error");
    expect(line?.["operation"]).toBe("confirm-review");
  });

  it("409s a frozen session before spending a GitHub write", async () => {
    arrangeFakeGate(fake, { repoId: REPO_ID });
    arrangeGitHub(fake);
    await seedPullRequest(harness.handle);
    const { cookie } = await seedSignIn(harness.handle, kp);
    await seedSessionDrafts(harness.handle);
    // A session on a NEWER Brief of the same PR freezes the one being read.
    const pr = await createTenantRepository(
      harness.handle,
      CTX,
    ).pullRequests.getByNumber(brandRepoId(BigInt(REPO_ID)), PR_NUMBER);
    if (pr === undefined) {
      throw new Error("pr missing");
    }
    const newer = await createArtifactStore(harness.handle, CTX).briefs.write({
      pullRequestId: pr.id,
      baseSha: BASE_SHA,
      headSha: "e".repeat(40),
      headIndex: 2,
      commitCount: 2,
      provider: "anthropic",
      model: "claude",
      effort: "high",
      bodyVersion: STORED_BODY_VERSION,
      body: JSON.stringify({ changeGroups: [], chunks: [] }),
      usedGroupIds: [],
    });
    await createTenantRepository(harness.handle, CTX).reviewSessions.setOutcome(
      { briefId: newer.id, reviewerId: REVIEWER },
      ReviewOutcomes.COMMENT,
    );

    const res = await postSubmit(app, cookie, makeValidBody());
    expect(res.status).toBe(409);
    expect(await readWireCode(res)).toBe("pr-changed-since-read");
    // Only the gate's own pass ran, the route never re-resolved.
    expect(listCallsPastGate(fake)).toEqual([]);
    expect(await readDraftStatuses(harness)).not.toContain("submitted");
  });

  it("posts to the FRESHLY resolved repo slug, never the cached name", async () => {
    // A mutating write must not trust the gate's positive-cache slug, which
    // is up to 60s stale after a rename plus name reuse: the route
    // re-resolves owner and name by the NUMERIC repo id before the write.
    arrangeFakeGate(fake, { repoId: REPO_ID });
    await seedPullRequest(harness.handle);
    const { cookie } = await seedSignIn(harness.handle, kp);
    await seedSessionDrafts(harness.handle);
    await cacheGatePass(cookie);
    arrangeGitHub(fake, { fullName: "octo/renamed" });

    const res = await postSubmit(app, cookie, makeValidBody());
    expect(res.status).toBe(201);
    expect(fake.listCalls("createPullRequestReview")).toEqual([
      expect.objectContaining({
        input: expect.objectContaining({ owner: "octo", repo: "renamed" }),
      }),
    ]);
  });

  it("404s fresh-resolution denial after access was cached", async () => {
    // The gate passes (positive cache semantics), but access was revoked
    // before the route's fresh resolve, the denial must collapse to the
    // same 404 a cold gate denial produces, never a distinguishable 502.
    arrangeFakeGate(fake, { repoId: REPO_ID });
    arrangeGitHub(fake);
    await seedPullRequest(harness.handle);
    const { cookie } = await seedSignIn(harness.handle, kp);
    await seedSessionDrafts(harness.handle);
    await cacheGatePass(cookie);
    fake.failOn("fetchRepositoryById", FakeFailures.FORBIDDEN);

    const res = await postSubmit(app, cookie, makeValidBody());
    expect(res.status).toBe(404);
    const pastGate = listCallsPastGate(fake).map((call) => call.operation);
    expect(pastGate).toEqual(["fetchRepositoryById"]);
    expect(countCalls(fake, "createPullRequestReview")).toBe(0);
    expect(await readDraftStatuses(harness)).toEqual(["draft", "draft"]);
  });

  it("reuses the viewer denial when an operator grant opens the PR", async () => {
    arrangeFakeGate(fake, { repoId: REPO_ID, viewerStatus: 404 });
    arrangeGitHub(fake);
    const { cookie } = await seedSignIn(harness.handle, kp);
    await seedPullRequest(harness.handle, OWNER);
    await seedSessionDrafts(harness.handle, undefined, OWNER);
    const operatorApp = createApp({
      logger: testLogger(),
      handle: harness.handle,
      webhookSecret: SECRET,
      auth: buildFakeAuthDeps(kp, fake),
      ...buildFakeInstallationDeps(fake),
      operatorToken: buildOperatorToken(OPERATOR_PAT),
    });

    const history = await operatorApp.request(HISTORY_PATH, {
      headers: { cookie: `__Host-mergebrief_session=${cookie}` },
    });
    expect(history.status).toBe(404);
    expect(listCallsPastGate(fake, OPERATOR_GATE_CALLS)).toEqual([]);
  });

  it("refuses a submit behind an operator pass with no-repo-write-access", async () => {
    // The reader sees the brief on the operator's pass; a write on the
    // operator's token would misattribute their review, so it never runs.
    arrangeFakeGate(fake, { repoId: REPO_ID, viewerStatus: 404 });
    arrangeGitHub(fake);
    const { cookie } = await seedSignIn(harness.handle, kp);
    await seedPullRequest(harness.handle, OWNER);
    await seedSessionDrafts(harness.handle, undefined, OWNER);
    const operatorApp = createApp({
      logger: testLogger(),
      handle: harness.handle,
      webhookSecret: SECRET,
      auth: buildFakeAuthDeps(kp, fake),
      ...buildFakeInstallationDeps(fake),
      operatorToken: buildOperatorToken(OPERATOR_PAT),
    });

    const res = await postSubmit(operatorApp, cookie, makeValidBody());

    expect(res.status).toBe(403);
    expect(await readWireCode(res)).toBe("no-repo-write-access");
    const pastGate = listCallsPastGate(fake, OPERATOR_GATE_CALLS);
    expect(listCallTokens(pastGate)).toEqual([ACCESS_TOKEN]);
    expect(countCalls(fake, "createPullRequestReview")).toBe(0);
    expect(await readDraftStatuses(harness)).toEqual(["draft", "draft"]);
  });

  it("keeps the preview and drafts when the operator turns delivery off", async () => {
    arrangeFakeGate(fake, { repoId: REPO_ID });
    arrangeGitHub(fake);
    await seedPullRequest(harness.handle);
    const { cookie } = await seedSignIn(harness.handle, kp);
    await seedSessionDrafts(harness.handle);
    const paused = createApp({
      reviewDispatchEnabled: false,
      logger: testLogger(),
      handle: harness.handle,
      webhookSecret: SECRET,
      auth: buildFakeAuthDeps(kp, fake),
      ...buildFakeInstallationDeps(fake),
    });

    const res = await postSubmit(paused, cookie, makeValidBody());

    expect(res.status).toBe(409);
    expect(await readWireCode(res)).toBe("review-dispatch-disabled");
    expect(countCalls(fake, "createPullRequestReview")).toBe(0);
    expect(await readDraftStatuses(harness)).toEqual(["draft", "draft"]);
  });

  it("settles a review sent before the operator turned delivery off", async () => {
    arrangeFakeGate(fake, { repoId: REPO_ID });
    arrangeGitHub(fake);
    await seedPullRequest(harness.handle);
    const { cookie } = await seedSignIn(harness.handle, kp);
    await seedSessionDrafts(harness.handle);
    const uncertain = buildOverriddenApp((client) => ({
      async submitPullRequestReview(input) {
        await client.submitPullRequestReview(input);
        return { ok: false, error: LOST_ANSWER };
      },
      async listReviewsByAuthor() {
        return { ok: false, error: LOST_ANSWER };
      },
    }));
    const preview = await postReview(
      uncertain,
      cookie,
      makeValidBody(),
      PREVIEW_PATH,
    );
    const { previewId } = (await preview.json()) as PreviewReviewResponse;
    await postReview(uncertain, cookie, { previewId }, CONFIRM_PATH);
    const paused = createApp({
      reviewDispatchEnabled: false,
      logger: testLogger(),
      handle: harness.handle,
      webhookSecret: SECRET,
      auth: buildFakeAuthDeps(kp, fake),
      ...buildFakeInstallationDeps(fake),
    });

    const res = await postReview(paused, cookie, { previewId }, CONFIRM_PATH);

    expect(res.status).toBe(201);
    expect(countCalls(fake, "submitPullRequestReview")).toBe(1);
    expect(await readDraftStatuses(harness)).toEqual([
      "submitted",
      "submitted",
    ]);
  });

  it("renews once on a 401 at the create and completes", async () => {
    const gate = arrangeFakeGate(fake, { repoId: REPO_ID });
    arrangeGitHub(fake);
    await seedPullRequest(harness.handle);
    const { cookie } = await seedSignIn(harness.handle, kp);
    await seedSessionDrafts(harness.handle);
    const expiring = buildOverriddenApp((client) => ({
      async createPullRequestReview(input) {
        fake.rejectToken(ACCESS_TOKEN);
        return client.createPullRequestReview(input);
      },
    }));

    const res = await postSubmit(expiring, cookie, makeValidBody());
    expect(res.status).toBe(201);
    expect(gate.tokenRefreshes()).toBe(1);
    expect(
      fake.listCalls("createPullRequestReview").map((c) => c.credential),
    ).toEqual([
      { kind: "reviewer", token: ACCESS_TOKEN },
      { kind: "reviewer", token: ROTATED_ACCESS_TOKEN },
    ]);
    expect(countCalls(fake, "submitPullRequestReview")).toBe(1);
    expect(await readSubmitAuditCount(harness)).toBe(1);
  });

  it("renews once on a 401 from a thread mutation and completes", async () => {
    const gate = arrangeFakeGate(fake, { repoId: REPO_ID });
    arrangeGitHub(fake);
    await seedPullRequest(harness.handle);
    const { cookie } = await seedSignIn(harness.handle, kp);
    await seedSessionDrafts(harness.handle);
    const expiring = buildOverriddenApp((client) => ({
      async addPullRequestReviewThread(input) {
        fake.rejectToken(ACCESS_TOKEN);
        return client.addPullRequestReviewThread(input);
      },
    }));

    const res = await postSubmit(expiring, cookie, makeValidBody());
    expect(res.status).toBe(201);
    expect(gate.tokenRefreshes()).toBe(1);
    expect(listThreadBodies(fake)).toEqual([
      "anchored note",
      "anchored note",
      "multi-line note",
    ]);
    expect(countCalls(fake, "submitPullRequestReview")).toBe(1);
  });

  it("deletes the pending review when a thread mutation fails", async () => {
    arrangeFakeGate(fake, { repoId: REPO_ID });
    arrangeGitHub(fake);
    fake.failOn("addPullRequestReviewThread", FakeFailures.SERVER_ERROR);
    await seedPullRequest(harness.handle);
    const { cookie } = await seedSignIn(harness.handle, kp);
    await seedSessionDrafts(harness.handle);

    const res = await postSubmit(app, cookie, makeValidBody());
    expect(res.status).toBe(502);
    expect(await readWireCode(res)).toBe("github-unavailable");
    expect(countCalls(fake, "addPullRequestReviewThread")).toBe(1);
    expect(countCalls(fake, "submitPullRequestReview")).toBe(0);
    expect(countCalls(fake, "deletePendingPullRequestReview")).toBe(1);
    expect(await findPendingReview(fake)).toBeUndefined();
    expect(await readDraftStatuses(harness)).toEqual(["draft", "draft"]);
    expect(await readClaims()).toEqual([null, null]);
    expect(await readSubmitAuditCount(harness)).toBe(0);
    const edited = await editDraft(cookie, await readFirstDraftId());
    expect(edited.status).toBe(204);
  });

  it("frees the drafts after a timed-out submit that never landed", async () => {
    arrangeFakeGate(fake, { repoId: REPO_ID });
    arrangeGitHub(fake);
    await seedPullRequest(harness.handle);
    const { cookie } = await seedSignIn(harness.handle, kp);
    await seedSessionDrafts(harness.handle);
    const timedOut = buildOverriddenApp(() => ({
      async submitPullRequestReview() {
        return { ok: false, error: { ...LOST_ANSWER, status: 408 } };
      },
    }));

    const response = await postSubmit(timedOut, cookie, makeValidBody());
    expect(response.status).toBe(502);
    expect(await readWireCode(response)).toBe("github-unavailable");
    expect(await findPendingReview(fake)).toBeUndefined();
    expect(await readClaims()).toEqual([null, null]);
    const again = await postSubmit(app, cookie, makeValidBody());
    expect(again.status).toBe(201);
  });

  it("frees the drafts when GitHub refuses a submit without an HTTP status", async () => {
    arrangeFakeGate(fake, { repoId: REPO_ID });
    arrangeGitHub(fake);
    await seedPullRequest(harness.handle);
    const { cookie } = await seedSignIn(harness.handle, kp);
    await seedSessionDrafts(harness.handle);
    const refusing = buildOverriddenApp(() => ({
      async submitPullRequestReview() {
        const message = "GitHub GraphQL query failed";
        const code = GitHubApiErrorCodes.RATE_LIMITED;
        const retryAfterSeconds = 0.05;
        return { ok: false, error: { code, message, retryAfterSeconds } };
      },
      async listReviewsByAuthor() {
        return { ok: false, error: LOST_ANSWER };
      },
    }));

    const response = await postSubmit(refusing, cookie, makeValidBody());
    expect(response.status).toBe(502);
    expect(await readWireCode(response)).toBe("github-unavailable");
    expect(await readClaims()).toEqual([null, null]);
    const again = await postSubmit(app, cookie, makeValidBody());
    expect(again.status).toBe(201);
  });

  it("releases the reservation after a throw before dispatch", async () => {
    arrangeFakeGate(fake, { repoId: REPO_ID });
    arrangeGitHub(fake);
    await seedPullRequest(harness.handle);
    const { cookie } = await seedSignIn(harness.handle, kp);
    await seedSessionDrafts(harness.handle);
    const interrupted = buildOverriddenApp(() => ({
      async addPullRequestReviewThread() {
        throw new Error("thread interrupted");
      },
    }));
    const response = await postSubmit(interrupted, cookie, makeValidBody());
    expect(response.status).toBe(500);
    expect(await readClaims()).toEqual([null, null]);
    expect(countCalls(fake, "submitPullRequestReview")).toBe(0);
  });

  it("holds a failed submit only until GitHub can say whether it landed", async () => {
    arrangeFakeGate(fake, { repoId: REPO_ID });
    arrangeGitHub(fake);
    await seedPullRequest(harness.handle);
    const { cookie } = await seedSignIn(harness.handle, kp);
    await seedSessionDrafts(harness.handle);
    const unreachable = buildOverriddenApp(() => ({
      async submitPullRequestReview() {
        return { ok: false, error: LOST_ANSWER };
      },
      async listReviewsByAuthor() {
        return { ok: false, error: LOST_ANSWER };
      },
    }));
    const preview = await postReview(
      unreachable,
      cookie,
      makeValidBody(),
      PREVIEW_PATH,
    );
    const { previewId } = (await preview.json()) as PreviewReviewResponse;
    const confirm = (target: ApiApp) =>
      postReview(target, cookie, { previewId }, CONFIRM_PATH);

    const lost = await confirm(unreachable);
    expect(lost.status).toBe(502);
    expect(await readWireCode(lost)).toBe("review-delivery-unconfirmed");
    const blocked = await postReview(
      unreachable,
      cookie,
      makeValidBody(),
      PREVIEW_PATH,
    );
    expect(blocked.status).toBe(502);
    expect(await readWireCode(blocked)).toBe("review-delivery-unconfirmed");

    expect(await readWireCode(await confirm(app))).toBe("pending-review-held");
    expect(await readClaims()).not.toContain(null);
    await discardLeftOpen();

    const checked = await confirm(app);
    expect(checked.status).toBe(409);
    expect(await readWireCode(checked)).toBe("review-not-delivered");
    expect(await readClaims()).toEqual([null, null]);
    expect(await readDraftStatuses(harness)).toEqual(["draft", "draft"]);
    const again = await postSubmit(app, cookie, makeValidBody());
    expect(again.status).toBe(201);
  });

  /** Send a review whose answer is lost, so only a later check can settle it. */
  async function loseDelivery(cookie: string): Promise<string> {
    const unreachable = buildOverriddenApp(() => ({
      async submitPullRequestReview() {
        return { ok: false, error: LOST_ANSWER };
      },
      async listReviewsByAuthor() {
        return { ok: false, error: LOST_ANSWER };
      },
    }));
    const body = makeValidBody();
    const preview = await postReview(unreachable, cookie, body, PREVIEW_PATH);
    const { previewId } = (await preview.json()) as PreviewReviewResponse;
    const lost = await postReview(
      unreachable,
      cookie,
      { previewId },
      CONFIRM_PATH,
    );
    expect(await readWireCode(lost)).toBe("review-delivery-unconfirmed");
    return previewId;
  }

  it("keeps comments the reviewer added on GitHub to an unsent review", async () => {
    arrangeFakeGate(fake, { repoId: REPO_ID });
    arrangeGitHub(fake);
    await seedPullRequest(harness.handle);
    const { cookie } = await seedSignIn(harness.handle, kp);
    await seedSessionDrafts(harness.handle);
    const previewId = await loseDelivery(cookie);
    const github = bindProbeClient(fake);
    const pending = await github.findPendingPullRequestReview(PR_NUMBER);
    expect.assert(pending.ok && pending.value);
    const { reviewId, reviewNodeId } = pending.value;
    await github.addPullRequestReviewThread({
      reviewNodeId,
      path: "src/a.ts",
      body: "added on GitHub",
      subjectType: ReviewSubjectTypes.LINE,
      line: 1,
      side: "RIGHT",
    });

    const checks = [
      await postReview(app, cookie, { previewId }, CONFIRM_PATH),
      await postReview(app, cookie, makeValidBody(), PREVIEW_PATH),
    ];
    for (const check of checks) {
      expect(check.status).toBe(409);
      expect(await readWireCode(check)).toBe("pending-review-held");
    }
    expect(countCalls(fake, "deletePendingPullRequestReview")).toBe(0);
    expect(await readClaims()).not.toContain(null);

    await github.deletePendingPullRequestReview({
      prNumber: PR_NUMBER,
      reviewId,
    });
    const settled = await postReview(app, cookie, { previewId }, CONFIRM_PATH);
    expect(await readWireCode(settled)).toBe("review-not-delivered");
    expect(await readClaims()).toEqual([null, null]);
  });

  it.each([
    ["the reviewer swapped", { ok: true, value: SWAPPED_COMMENTS }],
    ["it cannot read", { ok: false, error: LOST_ANSWER }],
  ] as const)(
    "keeps an unsent review whose comments %s",
    async (_case, held) => {
      arrangeFakeGate(fake, { repoId: REPO_ID });
      arrangeGitHub(fake);
      await seedPullRequest(harness.handle);
      const { cookie } = await seedSignIn(harness.handle, kp);
      await seedSessionDrafts(harness.handle);
      const failing = buildOverriddenApp(() => ({
        async submitPullRequestReview() {
          return { ok: false, error: LOST_ANSWER };
        },
        async listPendingReviewComments() {
          return held;
        },
        async listCommentsForReview() {
          return { ok: false, error: LOST_ANSWER };
        },
      }));

      const sent = await postSubmit(failing, cookie, makeValidBody());
      expect(await readWireCode(sent)).toBe("review-delivery-unconfirmed");
      expect(countCalls(fake, "deletePendingPullRequestReview")).toBe(0);
      expect(await readClaims()).not.toContain(null);
    },
  );

  it("holds the drafts of a refused submit it cannot take back", async () => {
    arrangeFakeGate(fake, { repoId: REPO_ID });
    arrangeGitHub(fake);
    await seedPullRequest(harness.handle);
    const { cookie } = await seedSignIn(harness.handle, kp);
    await seedSessionDrafts(harness.handle);
    fake.failOn("deletePendingPullRequestReview", FakeFailures.SERVER_ERROR);
    const refusing = buildOverriddenApp(() => ({
      async submitPullRequestReview() {
        const message = "GitHub GraphQL query failed";
        const code = GitHubApiErrorCodes.RATE_LIMITED;
        const retryAfterSeconds = 0.05;
        return { ok: false, error: { code, message, retryAfterSeconds } };
      },
    }));

    const sent = await postSubmit(refusing, cookie, makeValidBody());
    expect(await readWireCode(sent)).toBe("review-delivery-unconfirmed");
    expect(await readClaims()).not.toContain(null);

    await submitLeftOpen();
    const told = await postReview(app, cookie, makeValidBody(), PREVIEW_PATH);
    expect(await readWireCode(told)).toBe("review-already-delivered");
    const statuses = await readDraftStatuses(harness);
    expect(statuses).toEqual(["submitted", "submitted"]);
  });

  it("frees what a review finished on GitHub does not hold", async () => {
    arrangeFakeGate(fake, { repoId: REPO_ID });
    arrangeGitHub(fake);
    await seedPullRequest(harness.handle);
    const { cookie } = await seedSignIn(harness.handle, kp);
    await seedSessionDrafts(harness.handle);
    const previewId = await loseDelivery(cookie);
    await submitLeftOpen();
    const trimmed = buildOverriddenApp((client) => ({
      async listPendingReviewComments(reviewNodeId) {
        const held = await client.listPendingReviewComments(reviewNodeId);
        return held.ok ? { ok: true, value: held.value.slice(1) } : held;
      },
    }));

    const checked = await postReview(
      trimmed,
      cookie,
      { previewId },
      CONFIRM_PATH,
    );
    expect(checked.status).toBe(201);
    expect(await checked.json()).toMatchObject({
      commentsFolded: 0,
      commentsTotal: 1,
      finishedOnGitHub: true,
    });
    const headers = {
      [EXPECTED_VIEWER_HEADER]: String(REVIEWER_ID),
      cookie: `__Host-mergebrief_session=${cookie}`,
    };
    const history = await app.request(HISTORY_PATH, { headers });
    const shared = JSON.stringify(await history.json());
    expect(shared).toContain("multi-line note");
    expect(shared).not.toContain("anchored note");
    const statuses = await readDraftStatuses(harness);
    expect(statuses).toEqual(["draft", "submitted"]);

    // The first answer got lost, so the client asks about the same preview.
    const askedAgain = await postReview(
      trimmed,
      cookie,
      { previewId },
      CONFIRM_PATH,
    );
    expect(await askedAgain.json()).toMatchObject({
      commentsFolded: 0,
      commentsTotal: 1,
      finishedOnGitHub: true,
    });
  });

  it("never sends a review when only asked where it stands", async () => {
    arrangeFakeGate(fake, { repoId: REPO_ID });
    arrangeGitHub(fake);
    await seedPullRequest(harness.handle);
    const { cookie } = await seedSignIn(harness.handle, kp);
    await seedSessionDrafts(harness.handle);
    const preview = await postReview(
      app,
      cookie,
      makeValidBody(),
      PREVIEW_PATH,
    );
    const { previewId } = (await preview.json()) as PreviewReviewResponse;

    const check = { previewId, checkOnly: true };
    const checked = await postReview(app, cookie, check, CONFIRM_PATH);
    expect(await readWireCode(checked)).toBe("review-not-delivered");
    expect(countCalls(fake, "createPullRequestReview")).toBe(0);
  });

  it("records the verdict and words a review was finished with on GitHub", async () => {
    arrangeFakeGate(fake, { repoId: REPO_ID });
    arrangeGitHub(fake);
    await seedPullRequest(harness.handle);
    const { cookie } = await seedSignIn(harness.handle, kp);
    await seedSessionDrafts(harness.handle);
    const previewId = await loseDelivery(cookie);
    const github = bindProbeClient(fake);
    const pending = await github.findPendingPullRequestReview(PR_NUMBER);
    expect.assert(pending.ok && pending.value);
    const { reviewNodeId } = pending.value;
    await github.submitPullRequestReview({
      reviewNodeId,
      event: ReviewEvents.APPROVE,
      body: "Finished on GitHub",
    });

    const checked = await postReview(app, cookie, { previewId }, CONFIRM_PATH);
    expect(checked.status).toBe(201);
    const headers = {
      [EXPECTED_VIEWER_HEADER]: String(REVIEWER_ID),
      cookie: `__Host-mergebrief_session=${cookie}`,
    };
    const history = await app.request(HISTORY_PATH, { headers });
    expect(await history.json()).toMatchObject({
      reviews: [{ outcome: "approve", body: "Finished on GitHub" }],
    });
  });

  it("stays unconfirmed while GitHub cannot name the repository", async () => {
    arrangeFakeGate(fake, { repoId: REPO_ID });
    arrangeGitHub(fake);
    await seedPullRequest(harness.handle);
    const { cookie } = await seedSignIn(harness.handle, kp);
    await seedSessionDrafts(harness.handle);
    const previewId = await loseDelivery(cookie);
    await cacheGatePass(cookie);
    fake.failOn("fetchRepositoryById", FakeFailures.SERVER_ERROR);

    const checked = await postReview(app, cookie, { previewId }, CONFIRM_PATH);
    expect(checked.status).toBe(502);
    expect(await readWireCode(checked)).toBe("review-delivery-unconfirmed");
  });

  it("frees the drafts of a confirmation that stopped before it was sent", async () => {
    arrangeFakeGate(fake, { repoId: REPO_ID });
    arrangeGitHub(fake);
    await seedPullRequest(harness.handle);
    const { cookie } = await seedSignIn(harness.handle, kp);
    const briefId = await seedSessionDrafts(harness.handle);
    const body = makeValidBody();
    const preview = await postReview(app, cookie, body, PREVIEW_PATH);
    const { previewId } = (await preview.json()) as PreviewReviewResponse;
    const key = { briefId, reviewerId: REVIEWER, account: "octocat" };
    await createReviewAttempts(harness.handle, CTX).claim(key, previewId);
    const confirm = () => postReview(app, cookie, { previewId }, CONFIRM_PATH);

    const early = await confirm();
    expect(await readWireCode(early)).toBe("review-delivery-unconfirmed");
    expect(await readClaims()).not.toContain(null);
    await harness.raw(
      "update review_attempt set created_at = now() - interval '1 hour'",
    );
    const late = await confirm();
    expect(late.status).toBe(409);
    expect(await readWireCode(late)).toBe("review-not-delivered");
    expect(await readClaims()).toEqual([null, null]);
  });

  it("frees a review stuck on an earlier brief when the newer one previews", async () => {
    arrangeFakeGate(fake, { repoId: REPO_ID });
    arrangeGitHub(fake);
    await seedPullRequest(harness.handle);
    const { cookie } = await seedSignIn(harness.handle, kp);
    await seedSessionDrafts(harness.handle);
    const unreachable = buildOverriddenApp(() => ({
      async submitPullRequestReview() {
        return { ok: false, error: LOST_ANSWER };
      },
      async listReviewsByAuthor() {
        return { ok: false, error: LOST_ANSWER };
      },
    }));
    const lost = await postSubmit(unreachable, cookie, makeValidBody());
    expect(lost.status).toBe(502);
    const newHead = "e".repeat(40);
    await seedNextBrief(harness.handle, newHead);
    await discardLeftOpen();

    const next = await postReview(
      app,
      cookie,
      makeValidBody(),
      PREVIEW_PATH.replace(COMMIT_ID, newHead),
    );
    expect(next.status).toBe(200);
    expect(await next.json()).toMatchObject({
      comments: [{ body: "anchored note" }, { body: "multi-line note" }],
    });
    expect(await readClaims()).toEqual([null, null]);
    expect(await findPendingReview(fake)).toBeUndefined();
  });

  it("logs at warn when the pending review cannot be deleted", async () => {
    const capture = testLogging();
    arrangeFakeGate(fake, { repoId: REPO_ID });
    arrangeGitHub(fake);
    fake.failOn("addPullRequestReviewThread", FakeFailures.SERVER_ERROR);
    fake.failOn("deletePendingPullRequestReview", FakeFailures.SERVER_ERROR);
    await seedPullRequest(harness.handle);
    const { cookie } = await seedSignIn(harness.handle, kp);
    await seedSessionDrafts(harness.handle);

    const res = await postSubmit(
      buildCaptureApp(capture),
      cookie,
      makeValidBody(),
    );
    expect(res.status).toBe(502);
    const line = capture
      .lines()
      .find(
        (l) => l["msg"] === "pending review left behind after a failed submit",
      );
    expect(line?.["level"]).toBe("warn");
  });

  it("answers 201 on a lost submit ack once the review lists as published", async () => {
    arrangeFakeGate(fake, { repoId: REPO_ID });
    arrangeGitHub(fake);
    await seedPullRequest(harness.handle);
    const { cookie } = await seedSignIn(harness.handle, kp);
    await seedSessionDrafts(harness.handle);
    const lostAnswer = buildOverriddenApp((client) => ({
      async submitPullRequestReview(input) {
        const applied = await client.submitPullRequestReview(input);
        if (!applied.ok) {
          return applied;
        }
        return { ok: false, error: LOST_ANSWER };
      },
    }));

    const res = await postSubmit(lostAnswer, cookie, makeValidBody());
    expect(res.status).toBe(201);
    expect(await res.json()).toEqual({
      reviewId: expect.any(Number),
      commentsDegraded: false,
      commentsFolded: 0,
      commentsTotal: 2,
    });
    expect(countCalls(fake, "submitPullRequestReview")).toBe(1);
    expect(countCalls(fake, "listReviewsByAuthor")).toBe(1);
    expect(countCalls(fake, "deletePendingPullRequestReview")).toBe(0);
    expect(await readDraftStatuses(harness)).toEqual([
      "submitted",
      "submitted",
    ]);
  });

  it("preserves an unrelated pending review even when it is empty", async () => {
    arrangeFakeGate(fake, { repoId: REPO_ID });
    arrangeGitHub(fake, { reviews: [makeStalePendingReview([])] });
    await seedPullRequest(harness.handle);
    const { cookie } = await seedSignIn(harness.handle, kp);
    await seedSessionDrafts(harness.handle);

    const res = await postSubmit(app, cookie, makeValidBody());
    expect(res.status).toBe(409);
    expect(countCalls(fake, "createPullRequestReview")).toBe(1);
    expect(countCalls(fake, "deletePendingPullRequestReview")).toBe(0);
    expect(countCalls(fake, "submitPullRequestReview")).toBe(0);
  });

  it("409s pending-review-held instead of deleting a review with comments", async () => {
    arrangeFakeGate(fake, { repoId: REPO_ID });
    arrangeGitHub(fake, { reviews: [makeStalePendingReview(["one", "two"])] });
    await seedPullRequest(harness.handle);
    const { cookie } = await seedSignIn(harness.handle, kp);
    await seedSessionDrafts(harness.handle);

    const res = await postSubmit(app, cookie, makeValidBody());
    expect(res.status).toBe(409);
    expect(await readWireCode(res)).toBe("pending-review-held");
    expect(countCalls(fake, "createPullRequestReview")).toBe(1);
    expect(countCalls(fake, "deletePendingPullRequestReview")).toBe(0);
    expect(countCalls(fake, "addPullRequestReviewThread")).toBe(0);
    expect(await findPendingReview(fake)).toEqual(
      expect.objectContaining({ reviewId: STALE_REVIEW_ID }),
    );
    expect(await readDraftStatuses(harness)).toEqual(["draft", "draft"]);
    expect(await readSubmitAuditCount(harness)).toBe(0);
  });

  describe("threads sent together", () => {
    function makeBodies(count: number): string[] {
      return Array.from({ length: count }, (_, index) => `note ${index}`);
    }

    /** A signed-in reviewer holding `bodies` as drafts; answers the cookie. */
    async function seedReviewer(bodies: readonly string[]): Promise<string> {
      arrangeFakeGate(fake, { repoId: REPO_ID });
      arrangeGitHub(fake);
      await seedPullRequest(harness.handle);
      const { cookie } = await seedSignIn(harness.handle, kp);
      await seedSessionDrafts(harness.handle, bodies);
      return cookie;
    }

    function countGitHubWrites(): number {
      const writes: readonly GitHubOperation[] = [
        "createPullRequestReview",
        "addPullRequestReviewThread",
        "addPullRequestReviewThreads",
        "submitPullRequestReview",
      ];
      return writes.reduce(
        (total, operation) => total + countCalls(fake, operation),
        0,
      );
    }

    it.each([
      { comments: 1, writes: 3, reads: 0 },
      { comments: 2, writes: 4, reads: 0 },
      { comments: 3, writes: 3, reads: 1 },
      { comments: 10, writes: 3, reads: 1 },
      { comments: 11, writes: 4, reads: 1 },
      { comments: 64, writes: 9, reads: 1 },
    ])(
      "submits $comments comments in $writes writes and $reads reads",
      async ({ comments, writes, reads }) => {
        const bodies = makeBodies(comments);
        const cookie = await seedReviewer(bodies);

        const res = await postSubmit(app, cookie, makeValidBody());

        expect(res.status).toBe(201);
        expect(countGitHubWrites()).toBe(writes);
        expect(countCalls(fake, "readPendingReviewThreads")).toBe(reads);
        expect(listThreadBodies(fake)).toEqual(bodies);
      },
    );

    /** What GitHub attached to the review that was submitted, in order. */
    function listPublishedThreads(): unknown[] {
      const node = readSubmittedNodeId(fake);
      return listThreadInputs(fake).filter(
        (input) =>
          typeof input === "object" &&
          input !== null &&
          "reviewNodeId" in input &&
          input.reviewNodeId === node,
      );
    }

    /** The same comments as `seedReviewer` holds, as GitHub should have them. */
    function expectThreads(bodies: readonly string[]): unknown[] {
      const anchors = [
        { path: "src/a.ts", line: 12, side: "RIGHT" },
        { path: "src/b.ts", startLine: 25, line: 30, side: "LEFT" },
      ];
      return bodies.map((body, index) =>
        expect.objectContaining({ body, ...anchors[index % anchors.length] }),
      );
    }

    /** What GitHub does with threads that share a request, other than asked. */
    const FAULTS: Record<
      string,
      (
        client: ReviewerRepoClient,
        inputs: readonly AddReviewThreadInput[],
      ) => ReturnType<ReviewerRepoClient["addPullRequestReviewThreads"]>
    > = {
      async "drops a comment"(client, inputs) {
        const posted = await client.addPullRequestReviewThreads(
          inputs.slice(1),
        );
        if (!posted.ok) {
          return posted;
        }
        return {
          ok: true,
          value: [{ threadId: "PRRT_lost" }, ...posted.value],
        };
      },
      async "reorders the comments"(client, inputs) {
        const posted = await client.addPullRequestReviewThreads(
          inputs.toReversed(),
        );
        if (!posted.ok) {
          return posted;
        }
        return { ok: true, value: posted.value.toReversed() };
      },
      "puts a comment on another line"(client, [first, ...rest]) {
        const moved = first === undefined ? [] : [{ ...first, line: 13 }];
        return client.addPullRequestReviewThreads([...moved, ...rest]);
      },
      "puts a comment in another file"(client, [first, ...rest]) {
        const moved =
          first === undefined ? [] : [{ ...first, path: "src/c.ts" }];
        return client.addPullRequestReviewThreads([...moved, ...rest]);
      },
      "swaps two texts"(client, [first, second, ...rest]) {
        if (first === undefined || second === undefined) {
          throw new Error("needs two threads");
        }
        return client.addPullRequestReviewThreads([
          { ...first, body: second.body },
          { ...second, body: first.body },
          ...rest,
        ]);
      },
      // The second was refused, and the answer blames the first.
      async "refuses one comment and names another"(client, inputs) {
        const [first, , ...rest] = inputs;
        if (first === undefined) {
          throw new Error("needs a thread");
        }
        const posted = await client.addPullRequestReviewThreads([
          first,
          ...rest,
        ]);
        if (!posted.ok) {
          return posted;
        }
        const [landed, ...others] = posted.value;
        return { ok: true, value: [undefined, landed, ...others] };
      },
      async "applies part of a request"(client, inputs) {
        await client.addPullRequestReviewThreads(inputs.slice(0, 2));
        return { ok: false, error: LOST_ANSWER };
      },
      async "loses every answer"(client, inputs) {
        await client.addPullRequestReviewThreads(inputs);
        return { ok: false, error: LOST_ANSWER };
      },
    };

    it.each(Object.entries(FAULTS))(
      "publishes every comment once and in place when GitHub %s",
      async (_fault, attach) => {
        const bodies = makeBodies(12);
        const cookie = await seedReviewer(bodies);
        const faulty = buildOverriddenApp((client) => ({
          addPullRequestReviewThreads: (inputs) => attach(client, inputs),
        }));

        const res = await postSubmit(faulty, cookie, makeValidBody());

        expect(res.status).toBe(201);
        expect(listPublishedThreads()).toEqual(expectThreads(bodies));
        expect(countCalls(fake, "submitPullRequestReview")).toBe(1);
        const reviewId = await readReviewId(res);
        expect(await readReviewPublished(fake, reviewId)).toBe(true);
        expect(await findPendingReview(fake)).toBeUndefined();
      },
    );

    it("publishes nothing when a deleted review's comments stay behind", async () => {
      const cookie = await seedReviewer(makeBodies(12));
      const kept: AddReviewThreadInput[] = [];
      const keeping = buildOverriddenApp((client) => ({
        async addPullRequestReviewThreads(inputs) {
          kept.push(...inputs);
          await client.addPullRequestReviewThreads(inputs);
          return { ok: false, error: LOST_ANSWER };
        },
        async createPullRequestReview(input) {
          const created = await client.createPullRequestReview(input);
          if (created.ok) {
            const { reviewNodeId } = created.value;
            await client.addPullRequestReviewThreads(
              kept.map((thread) => ({ ...thread, reviewNodeId })),
            );
          }
          return created;
        },
      }));

      const res = await postSubmit(keeping, cookie, makeValidBody());

      expect(res.status).toBe(502);
      expect(await readWireCode(res)).toBe("review-delivery-unconfirmed");
      expect(countCalls(fake, "submitPullRequestReview")).toBe(0);
      expect(new Set(await readDraftStatuses(harness))).toEqual(
        new Set(["draft"]),
      );
    });

    /** What the reviewer does to the open review once `inputs` are on it. */
    const REVIEWER_WRITES: Record<
      string,
      (
        client: ReviewerRepoClient,
        inputs: readonly AddReviewThreadInput[],
      ) => ReturnType<ReviewerRepoClient["addPullRequestReviewThreads"]>
    > = {
      async "adds a comment"(client, inputs) {
        const posted = await client.addPullRequestReviewThreads(inputs);
        await client.addPullRequestReviewThreads(
          inputs.slice(0, 1).map((thread) => ({ ...thread, body: "mine" })),
        );
        return posted;
      },
      async "copies a comment to another line"(client, inputs) {
        const posted = await client.addPullRequestReviewThreads(inputs);
        await client.addPullRequestReviewThreads(
          inputs.slice(0, 1).map((thread) => ({ ...thread, line: 40 })),
        );
        return posted;
      },
      "edits a comment"(client, [first, ...rest]) {
        const edited = first === undefined ? [] : [{ ...first, body: "mine" }];
        return client.addPullRequestReviewThreads([...edited, ...rest]);
      },
    };

    it.each(Object.entries(REVIEWER_WRITES))(
      "leaves the review to a reviewer who %s on GitHub meanwhile",
      async (_case, attach) => {
        const cookie = await seedReviewer(makeBodies(12));
        const writing = buildOverriddenApp((client) => ({
          addPullRequestReviewThreads: (inputs) => attach(client, inputs),
        }));

        const res = await postSubmit(writing, cookie, makeValidBody());

        expect(res.status).toBe(502);
        expect(await readWireCode(res)).toBe("review-delivery-unconfirmed");
        expect(countCalls(fake, "submitPullRequestReview")).toBe(0);
        expect(countCalls(fake, "deletePendingPullRequestReview")).toBe(0);
        expect(await findPendingReview(fake)).toBeDefined();
      },
    );

    /** GitHub keeps the words and spells the space around them its own way. */
    function respell(thread: AddReviewThreadInput): AddReviewThreadInput {
      const lines = thread.body.split("\n").map((line) => line.trimEnd());
      return { ...thread, body: lines.join("\r\n").trim() };
    }

    const SPACED_BODIES = [
      "first line  \nsecond line\t\n\n    indented\n",
      "  padded  ",
      "```suggestion\n  return 1; \n```\n\n",
    ];

    it("submits comments GitHub respells in one go", async () => {
      const cookie = await seedReviewer(SPACED_BODIES);
      const respelling = buildOverriddenApp((client) => ({
        addPullRequestReviewThreads: (inputs) =>
          client.addPullRequestReviewThreads(inputs.map(respell)),
      }));

      const res = await postSubmit(respelling, cookie, makeValidBody());

      expect(res.status).toBe(201);
      expect(countCalls(fake, "createPullRequestReview")).toBe(1);
      expect(countCalls(fake, "deletePendingPullRequestReview")).toBe(0);
    });

    it("starts over a review whose comments GitHub respelled", async () => {
      const cookie = await seedReviewer(SPACED_BODIES);
      let answered = false;
      const losing = buildOverriddenApp((client) => ({
        async addPullRequestReviewThreads(inputs) {
          const posted = await client.addPullRequestReviewThreads(
            inputs.map(respell),
          );
          if (answered) {
            return posted;
          }
          answered = true;
          return { ok: false, error: LOST_ANSWER };
        },
      }));

      const res = await postSubmit(losing, cookie, makeValidBody());

      expect(res.status).toBe(201);
      expect(countCalls(fake, "createPullRequestReview")).toBe(2);
      expect(countCalls(fake, "submitPullRequestReview")).toBe(1);
    });

    it("halves the requests before it sends the threads one by one", async () => {
      const cookie = await seedReviewer(makeBodies(45));
      const sizes: number[] = [];
      const slow = buildOverriddenApp((client) => ({
        async addPullRequestReviewThreads(inputs) {
          sizes.push(inputs.length);
          if (inputs.length > 5) {
            return { ok: false, error: LOST_ANSWER };
          }
          return client.addPullRequestReviewThreads(inputs);
        },
      }));

      const res = await postSubmit(slow, cookie, makeValidBody());

      expect(res.status).toBe(201);
      expect(sizes).toEqual([10, ...Array.from({ length: 9 }, () => 5)]);
      expect(countCalls(fake, "addPullRequestReviewThread")).toBe(0);
    });

    it("still submits when the review cannot be read back", async () => {
      const bodies = makeBodies(3);
      const cookie = await seedReviewer(bodies);
      fake.failOn("readPendingReviewThreads", FakeFailures.SERVER_ERROR);

      const res = await postSubmit(app, cookie, makeValidBody());

      expect(res.status).toBe(201);
      expect(countCalls(fake, "addPullRequestReviewThread")).toBe(3);
      expect(listPublishedThreads()).toEqual(expectThreads(bodies));
    });

    /**
     * An app GitHub limits once, after two threads of a request landed. Every
     * GraphQL read meets the same limit until it is over.
     */
    function buildLimitedApp(retryAfterSeconds: number): ApiApp {
      let limitedUntil: number | undefined;
      return buildOverriddenApp((client) => ({
        async addPullRequestReviewThreads(inputs) {
          if (limitedUntil !== undefined) {
            return client.addPullRequestReviewThreads(inputs);
          }
          limitedUntil = performance.now() + retryAfterSeconds * 1000;
          await client.addPullRequestReviewThreads(inputs.slice(0, 2));
          return { ok: false, error: { ...RATE_LIMITED, retryAfterSeconds } };
        },
        async listPendingReviewComments(reviewNodeId) {
          if (performance.now() < (limitedUntil ?? 0)) {
            return { ok: false, error: RATE_LIMITED };
          }
          return client.listPendingReviewComments(reviewNodeId);
        },
      }));
    }

    it("waits out a short rate limit and starts the review over", async () => {
      const bodies = makeBodies(12);
      const cookie = await seedReviewer(bodies);
      const waitSeconds = 0.2;
      const startedAt = performance.now();

      const res = await postSubmit(
        buildLimitedApp(waitSeconds),
        cookie,
        makeValidBody(),
      );

      expect(res.status).toBe(201);
      expect(performance.now() - startedAt).toBeGreaterThanOrEqual(
        waitSeconds * 1000,
      );
      expect(countCalls(fake, "createPullRequestReview")).toBe(2);
      expect(listPublishedThreads()).toEqual(expectThreads(bodies));
    });

    it("frees the drafts when a rate limit outlasts the submit", async () => {
      const cookie = await seedReviewer(makeBodies(3));

      const res = await postSubmit(
        buildLimitedApp(3600),
        cookie,
        makeValidBody(),
      );

      expect(res.status).toBe(502);
      expect(await readWireCode(res)).toBe("github-unavailable");
      expect(countCalls(fake, "createPullRequestReview")).toBe(1);
      expect(await findPendingReview(fake)).toBeUndefined();
      expect(await readClaims()).toEqual([null, null, null]);
    });

    it("opens no second review while the first may still be there", async () => {
      const cookie = await seedReviewer(makeBodies(3));
      fake.failOn("addPullRequestReviewThreads", FakeFailures.SERVER_ERROR);
      fake.failOn("deletePendingPullRequestReview", FakeFailures.SERVER_ERROR);

      const res = await postSubmit(app, cookie, makeValidBody());

      expect(res.status).toBe(502);
      expect(await readWireCode(res)).toBe("review-delivery-unconfirmed");
      expect(countCalls(fake, "createPullRequestReview")).toBe(1);
      expect(countCalls(fake, "submitPullRequestReview")).toBe(0);
      expect(await readClaims()).toHaveLength(3);
      expect(await readClaims()).not.toContain(null);
    });

    it("gives up on a refusal without sending the threads one by one", async () => {
      const cookie = await seedReviewer(makeBodies(3));
      fake.failOn("addPullRequestReviewThreads", FakeFailures.FORBIDDEN);

      const res = await postSubmit(app, cookie, makeValidBody());

      expect(res.status).toBe(403);
      expect(countCalls(fake, "createPullRequestReview")).toBe(1);
      expect(countCalls(fake, "addPullRequestReviewThread")).toBe(0);
      expect(await findPendingReview(fake)).toBeUndefined();
    });

    it("refuses a second submit and an edit while the threads are on their way", async () => {
      const bodies = makeBodies(3);
      const cookie = await seedReviewer(bodies);
      const draftId = await readFirstDraftId();
      const meanwhile: Response[] = [];
      const watched = buildOverriddenApp((client) => ({
        async addPullRequestReviewThreads(inputs) {
          meanwhile.push(
            await postSubmit(app, cookie, makeValidBody()),
            await editDraft(cookie, draftId),
          );
          return client.addPullRequestReviewThreads(inputs);
        },
      }));

      const res = await postSubmit(watched, cookie, makeValidBody());

      expect(res.status).toBe(201);
      const codes = await Promise.all(meanwhile.map(readWireCode));
      expect(codes).toEqual([
        "draft-publish-in-doubt",
        "draft-publish-pending",
      ]);
      expect(countCalls(fake, "submitPullRequestReview")).toBe(1);
      expect(listThreadBodies(fake)).toEqual(bodies);
    });

    it("publishes nothing and holds the drafts when the api dies part way", async () => {
      const cookie = await seedReviewer(makeBodies(12));
      const reached = Promise.withResolvers<void>();
      const dying = buildOverriddenApp((client) => ({
        async addPullRequestReviewThreads(inputs) {
          await client.addPullRequestReviewThreads(inputs);
          reached.resolve();
          return new Promise<never>(() => undefined);
        },
      }));

      void postSubmit(dying, cookie, makeValidBody());
      await reached.promise;
      const retry = await postSubmit(app, cookie, makeValidBody());

      expect(retry.status).toBe(409);
      expect(await readWireCode(retry)).toBe("draft-publish-in-doubt");
      expect(countCalls(fake, "submitPullRequestReview")).toBe(0);
      const statuses = await readDraftStatuses(harness);
      expect(new Set(statuses)).toEqual(new Set(["draft"]));
      expect(statuses).toHaveLength(12);
    });
  });

  it("unknown-commit 422 fails closed with 409 and no retry, no audit", async () => {
    arrangeFakeGate(fake, { repoId: REPO_ID });
    arrangeGitHub(fake);
    fake.failOn("createPullRequestReview", FakeFailures.UNKNOWN_COMMIT);
    await seedPullRequest(harness.handle);
    const { cookie } = await seedSignIn(harness.handle, kp);
    await seedSessionDrafts(harness.handle);

    const res = await postSubmit(app, cookie, makeValidBody());
    expect(res.status).toBe(409);
    expect(await readWireCode(res)).toBe("pr-rewritten-since-read");
    // Error responses keep the gated-route no-store posture too.
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(countCalls(fake, "createPullRequestReview")).toBe(1);
    expect(countCalls(fake, "addPullRequestReviewThread")).toBe(0);
    expect(countCalls(fake, "deletePendingPullRequestReview")).toBe(0);
    expect(await readSubmitAuditCount(harness)).toBe(0);
  });

  it("allows a second review that carries only the verdict", async () => {
    arrangeFakeGate(fake, { repoId: REPO_ID });
    arrangeGitHub(fake);
    await seedPullRequest(harness.handle);
    const { cookie } = await seedSignIn(harness.handle, kp);
    await seedSessionDrafts(harness.handle);

    const first = await postSubmit(app, cookie, makeValidBody());
    const second = await postSubmit(app, cookie, makeValidBody());
    expect(first.status).toBe(201);
    expect(second.status).toBe(201);
    expect(countCalls(fake, "createPullRequestReview")).toBe(2);
    // The drafts went out with the first review; the second posts none again.
    expect(countCalls(fake, "addPullRequestReviewThread")).toBe(2);
    expect(await readSubmitAuditCount(harness)).toBe(2);
  });

  describe("the claim a submit holds", () => {
    const PREVIOUS_HEAD = "e".repeat(40);

    async function countRows(table: string): Promise<number> {
      const rows = await harness.raw(`select count(*)::int as n from ${table}`);
      return Number(rows[0]?.["n"]);
    }

    async function writeBrief(
      headSha: string,
      headIndex: number,
    ): Promise<BriefRowId> {
      const pr = await createTenantRepository(
        harness.handle,
        CTX,
      ).pullRequests.getByNumber(brandRepoId(BigInt(REPO_ID)), PR_NUMBER);
      if (pr === undefined) {
        throw new Error("seed: pr missing");
      }
      const written = await createArtifactStore(
        harness.handle,
        CTX,
      ).briefs.write({
        pullRequestId: pr.id,
        baseSha: BASE_SHA,
        headSha,
        headIndex,
        commitCount: headIndex,
        provider: "anthropic",
        model: "claude",
        effort: "high",
        bodyVersion: STORED_BODY_VERSION,
        body: BRIEF_BODY,
        anchorState: "anchored",
        usedGroupIds: [],
      });
      return written.id;
    }

    /**
     * Drafts on a session one Brief back, so the Brief the submit names has
     * no session yet. `linked` writes the hop that lets them carry in place;
     * without it every carried anchor orphans.
     */
    async function seedPreviousDrafts(
      bodies: readonly string[],
      linked: boolean,
    ): Promise<void> {
      const previous = await writeBrief(PREVIOUS_HEAD, 1);
      await writeBrief(COMMIT_ID, 2);
      for (const body of bodies) {
        await writeDraft(
          harness.handle,
          previous,
          {
            kind: CommentAnchorKinds.LINE,
            file: "src/a.ts",
            side: DiffSides.NEW,
            startLine: 12,
            endLine: 12,
          },
          body,
        );
      }
      if (!linked) {
        return;
      }
      const pr = await createTenantRepository(
        harness.handle,
        CTX,
      ).pullRequests.getByNumber(brandRepoId(BigInt(REPO_ID)), PR_NUMBER);
      if (pr === undefined) {
        throw new Error("seed: pr missing");
      }
      await createArtifactStore(harness.handle, CTX).hunkSpans.write({
        pullRequestId: pr.id,
        baselineSha: PREVIOUS_HEAD,
        headSha: COMMIT_ID,
        spans: [
          {
            file: "src/app.ts",
            hunks: [{ oldStart: 1, oldLines: 1, newStart: 1, newLines: 1 }],
          },
        ],
      });
    }

    it("creates no session for a submit with nothing to say", async () => {
      arrangeFakeGate(fake, { repoId: REPO_ID });
      arrangeGitHub(fake);
      await seedPullRequest(harness.handle);
      const { cookie } = await seedSignIn(harness.handle, kp);
      await seedSessionDrafts(harness.handle, []);

      const res = await postSubmit(app, cookie, { outcome: "comment" });

      expect(res.status).toBe(400);
      expect(listCallsPastGate(fake)).toEqual([]);
      expect(await countRows("review_session")).toBe(0);
    });

    it("creates no session for a submit refused on an orphaned draft", async () => {
      arrangeFakeGate(fake, { repoId: REPO_ID });
      arrangeGitHub(fake);
      await seedPullRequest(harness.handle);
      const { cookie } = await seedSignIn(harness.handle, kp);
      await seedPreviousDrafts(["lost its place"], false);

      const res = await postSubmit(app, cookie, makeValidBody());

      expect(res.status).toBe(409);
      expect(await readWireCode(res)).toBe("draft-anchor-orphaned");
      expect(listCallsPastGate(fake)).toEqual([]);
      expect(await countRows("review_session")).toBe(1);
    });

    it("creates no session for a submit over the fold budget", async () => {
      arrangeFakeGate(fake, { repoId: REPO_ID });
      arrangeGitHub(fake);
      await seedPullRequest(harness.handle);
      const { cookie } = await seedSignIn(harness.handle, kp);
      await seedPreviousDrafts(["x".repeat(40_000), "y".repeat(40_000)], true);

      const res = await postSubmit(app, cookie, { outcome: "comment" });

      expect(res.status).toBe(400);
      expect(listCallsPastGate(fake)).toEqual([]);
      expect(await countRows("review_session")).toBe(1);
    });

    it("posts the carried drafts once the claim saves the session", async () => {
      arrangeFakeGate(fake, { repoId: REPO_ID });
      arrangeGitHub(fake);
      await seedPullRequest(harness.handle);
      const { cookie } = await seedSignIn(harness.handle, kp);
      await seedPreviousDrafts(["carried across"], true);

      const res = await postSubmit(app, cookie, makeValidBody());

      expect(res.status).toBe(201);
      expect(listThreadBodies(fake)).toEqual(["carried across"]);
      expect(await countRows("review_session")).toBe(2);
    });

    it("saves the claim before GitHub is called", async () => {
      let claimsAtCall: unknown[] = [];
      arrangeFakeGate(fake, { repoId: REPO_ID });
      arrangeGitHub(fake);
      await seedPullRequest(harness.handle);
      const { cookie } = await seedSignIn(harness.handle, kp);
      await seedSessionDrafts(harness.handle);
      const watched = buildOverriddenApp((client) => ({
        async createPullRequestReview(input) {
          claimsAtCall = await readClaims();
          return client.createPullRequestReview(input);
        },
      }));

      expect((await postSubmit(watched, cookie, makeValidBody())).status).toBe(
        201,
      );

      expect(claimsAtCall).toHaveLength(2);
      expect(claimsAtCall.every((claim) => typeof claim === "string")).toBe(
        true,
      );
    });

    it("settles the submitted drafts and clears their claim", async () => {
      arrangeFakeGate(fake, { repoId: REPO_ID });
      arrangeGitHub(fake);
      await seedPullRequest(harness.handle);
      const { cookie } = await seedSignIn(harness.handle, kp);
      await seedSessionDrafts(harness.handle);

      expect((await postSubmit(app, cookie, makeValidBody())).status).toBe(201);

      expect(await readDraftStatuses(harness)).toEqual([
        "submitted",
        "submitted",
      ]);
      expect(await readClaims()).toEqual([null, null]);
    });

    it("keeps the claim when the submit cannot be confirmed", async () => {
      arrangeFakeGate(fake, { repoId: REPO_ID });
      arrangeGitHub(fake);
      fake.failOn("submitPullRequestReview", FakeFailures.SERVER_ERROR);
      fake.failOn("listReviewsByAuthor", FakeFailures.FORBIDDEN);
      await seedPullRequest(harness.handle);
      const { cookie } = await seedSignIn(harness.handle, kp);
      await seedSessionDrafts(harness.handle);

      const res = await postSubmit(app, cookie, makeValidBody());

      expect(res.status).toBe(502);
      expect(countCalls(fake, "deletePendingPullRequestReview")).toBe(0);
      expect(await readDraftStatuses(harness)).toEqual(["draft", "draft"]);
      const claims = await readClaims();
      expect(claims.every((claim) => typeof claim === "string")).toBe(true);
      const edited = await editDraft(cookie, await readFirstDraftId());
      expect(edited.status).toBe(409);
      expect(await readWireCode(edited)).toBe("draft-publish-pending");
    });

    it("409s draft-publish-in-doubt while a held draft is in doubt", async () => {
      arrangeFakeGate(fake, { repoId: REPO_ID });
      arrangeGitHub(fake);
      await seedPullRequest(harness.handle);
      const { cookie } = await seedSignIn(harness.handle, kp);
      const briefId = await seedSessionDrafts(harness.handle);
      const claimed = await createTenantRepository(
        harness.handle,
        CTX,
      ).reviewSessions.claimDrafts(
        { briefId, reviewerId: REVIEWER },
        {
          draftIds: [BigInt(await readFirstDraftId())],
          now: new Date(Date.now() - PUBLISH_CLAIM_LEASE_MS - 60_000),
        },
      );
      if (!claimed.ok) {
        throw new Error("claim seed failed");
      }

      const res = await postSubmit(app, cookie, makeValidBody());

      expect(res.status).toBe(409);
      expect(await readWireCode(res)).toBe("draft-publish-in-doubt");
      expect(listCallsPastGate(fake)).toEqual([]);
    });

    it("answers an honest 403 when GitHub forbids the review", async () => {
      arrangeFakeGate(fake, { repoId: REPO_ID });
      arrangeGitHub(fake);
      fake.failOn("createPullRequestReview", FakeFailures.FORBIDDEN);
      await seedPullRequest(harness.handle);
      const { cookie } = await seedSignIn(harness.handle, kp);
      await seedSessionDrafts(harness.handle);

      const res = await postSubmit(app, cookie, makeValidBody());

      expect(res.status).toBe(403);
      expect(await readWireCode(res)).toBe("github-permission");
      expect(await readClaims()).toEqual([null, null]);
    });
  });
});
