import { ExplanationModes } from "brief-core/explanation-policy";
import { Providers } from "types/generator-config";
import {
  ExplanationOrigins,
  createGenerationProjection,
  createIngestRoutines,
  createLiveReadStore,
  readExplanationJob,
  GenerationKinds,
  type ExplanationRoute,
  type PullRequestRowId,
} from "persistence";
import {
  baseSha,
  headSha,
  outcome,
  pushRevision,
  seedAttempt,
  seedRevision,
  seedResult,
  enableExplanation,
  SUBSCRIPTION_ROUTE,
} from "./fixtures";
import { seedConnection, succeedTestRun } from "persistence/testing";
import { ConnectionStates, ConnectionTypes } from "types/connections";
import {
  EXPECTED_VIEWER_HEADER,
  type ExplanationResponse,
  type ExplanationAttemptResponse,
  type SetSavedItemResponse,
} from "contract";
import { randomUUID } from "node:crypto";
import {
  createUserOctokit,
  fetchPullRequest,
  GitHubApiErrorCodes,
  type RepoReader,
} from "github";
import { FakeFailures, makeFakeGitHub, type FakeGitHub } from "github/testing";
import { expect, it, vi } from "vitest";
import type { ExplanationServices } from "../../src/routes/repos/pr/explanation/types";
import {
  LIVE_READ_STALE_MS,
  LIVE_READ_WAIT_MS,
} from "../../src/routes/live-read/consts";
import { createApp } from "../../src";
import {
  KEY_REF,
  brandRepoId,
  PR_NUMBER,
  REPO_SLUG,
  SECRET,
  SAME_ORIGIN_HEADERS,
  createKeyProvider,
} from "../fixtures";
import { testLogger } from "../logging";
import {
  arrangeFakePullRequest,
  makeFakePullRequestInfo,
  arrangeFakeGate,
  buildFakeAuthDeps,
  buildFakeInstallationDeps,
  stubRefusedTokenRefresh,
} from "../reviewer-github";
import { CTX, REPO_ID, REVIEWER, seedBrief } from "../session/fixtures";
import { registerSharedPglite } from "../shared-pglite";
import { AccessLevels, PrStates, type PrState } from "types";
import { seedApiToken, seedSignIn } from "../sign-in";

const harness = registerSharedPglite();
const PULL = `/api/repos/${REPO_ID}/pulls/${PR_NUMBER}`;
const ROOT = `${PULL}/explanation`;
const SAVED_ITEMS = `${PULL}/session/saved-items`;
const SAVED_ITEM_ID = "e051cd60-f0ca-438d-b120-2bc5aa76f712";
const SPAN = `?base=${baseSha}&head=${headSha}`;

async function openExplanation(
  explanation?: ExplanationServices,
  explanationRoute?: ExplanationRoute,
  installed = true,
) {
  const { handle } = harness;
  const provider = createKeyProvider();
  const fake = makeFakeGitHub();
  arrangeFakeGate(fake, { repoId: REPO_ID, inInstallation: installed });
  const { cookie, grantId } = await seedSignIn(handle, provider);
  const scope = installed ? CTX : { ownerUserId: REVIEWER };
  const target = await seedRevision(handle, undefined, scope);
  const app = createApp({
    handle,
    explanationRoute,
    explanation,
    webhookSecret: SECRET,
    logger: testLogger(),
    operatorIds: new Set([REVIEWER]),
    auth: buildFakeAuthDeps(provider, fake),
    ...buildFakeInstallationDeps(fake),
  });
  const headers = {
    [EXPECTED_VIEWER_HEADER]: String(REVIEWER),
    cookie: `__Host-mergebrief_session=${cookie}`,
  };
  function get(path = "", span = SPAN) {
    return app.request(ROOT + path + span, { headers });
  }
  function post(body: unknown, auth: Record<string, string> = headers) {
    return app.request(ROOT + "/requests" + SPAN, {
      method: "POST",
      headers: {
        ...auth,
        ...SAME_ORIGIN_HEADERS,
        "content-type": "application/json",
      },
      body: JSON.stringify(body),
    });
  }
  function putSavedItem(
    id: string,
    extra = {},
    span = SPAN,
    auth: Record<string, string> = headers,
    itemId = SAVED_ITEM_ID,
  ) {
    return app.request(`${SAVED_ITEMS}/${itemId}${span}`, {
      method: "PUT",
      headers: {
        ...auth,
        ...SAME_ORIGIN_HEADERS,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        target: { kind: "outcome", id },
        ...extra,
      }),
    });
  }
  return {
    fake,
    get,
    post,
    putSavedItem,
    app,
    headers,
    target,
    provider,
    grantId,
  };
}

it("refuses explanation access after the cookie changes accounts", async () => {
  const { app, headers, post } = await openVerified();
  const changed = { ...headers, [EXPECTED_VIEWER_HEADER]: "another-reviewer" };
  const paths = ["", "/history", "/1/evidence", "/estimate", "/requests/1"];
  const reads = await Promise.all(
    paths.map((path) =>
      Promise.resolve(app.request(ROOT + path + SPAN, { headers: changed })),
    ),
  );
  expect(reads.map((read) => read.status)).toEqual(paths.map(() => 404));
  expect((await post({ quoteId }, changed)).status).toBe(404);
});

it("keeps the ordinary Brief available with no explanation policy", async () => {
  const { get } = await openExplanation();
  const response = await get();
  expect(response.status).toBe(200);
  expect(response.headers.get("cache-control")).toBe("no-store");
  expect(await response.json()).toEqual({
    state: "disabled",
    enabled: false,
    canRequest: false,
    offForInstance: true,
  });
});

it("does not call explanations off when only this repository lacks them", async () => {
  const { get } = await openExplanation();
  await enableExplanation(harness.handle, { repositories: [] });
  const response = await get();
  expect(await response.json()).toEqual({
    state: "disabled",
    enabled: false,
    canRequest: false,
  });
});

it("shows only the ordinary Brief when there is no answer", async () => {
  const { get } = await openExplanation();
  await enableExplanation(harness.handle);
  const response = await get();
  expect(await response.json()).toEqual({
    state: "ordinary-only",
    enabled: true,
    canRequest: false,
  });
  expect((await get("", "?base=base")).status).toBe(400);
  expect((await get("", "?base=base&head=other")).status).toBe(404);
});

it("tells the page when an automatic explanation is still to come", async () => {
  const { get, target, grantId } = await openExplanation();
  const { handle } = harness;
  const isAwaited = async () => {
    const response = await get();
    const view = (await response.json()) as ExplanationResponse;
    return view.awaitsAutomatic === true;
  };
  const run = {
    pullRequestId: target.pullRequestId,
    headSha,
    baselineSha: null,
    kind: GenerationKinds.BRIEF,
  } as const;
  const generations = createGenerationProjection(handle, CTX);
  await generations.upsertPending(run);
  await enableExplanation(handle);
  expect(await isAwaited()).toBe(false);

  await enableExplanation(handle, { mode: ExplanationModes.AUTOMATIC });
  expect(await isAwaited()).toBe(true);
  await succeedTestRun(generations, run);
  expect(await isAwaited()).toBe(true);

  await harness.raw(
    "update generation set updated_at = now() - interval '2 minutes'",
    [],
  );
  expect(await isAwaited()).toBe(true);
  await harness.raw(
    "update generation set updated_at = now() - interval '6 minutes'",
    [],
  );
  expect(await isAwaited()).toBe(false);
  await harness.raw("update generation set updated_at = now()", []);
  await seedAttempt(handle, target, grantId);
  expect(await isAwaited()).toBe(false);
});

it("shows the original revision, generation and passage details", async () => {
  const { get, target } = await openExplanation();
  await enableExplanation(harness.handle);
  const id = await seedResult(harness, target);
  const response = await get();
  expect(await response.json()).toMatchObject({
    state: "current",
    result: {
      id,
      baseSha,
      headSha,
      headIndex: 1,
      current: true,
      generatedAt: expect.any(String),
      sources: [{ kind: "request", reference: "request" }],
      answer: {
        headline: "Offline",
        summary: "It retries later.",
        outcomes: [
          { first: { ref: headSha, side: "new", lines: ["retry();"] } },
        ],
      },
    },
  });
});

it("keeps a pushed revision in history with its exact evidence", async () => {
  const { get, target } = await openExplanation();
  await enableExplanation(harness.handle);
  const id = await seedResult(harness, target);
  await pushRevision(harness.handle);
  const show = await get();
  expect(await show.json()).toEqual({
    state: "historical",
    enabled: true,
    canRequest: false,
    outdatedResult: expect.objectContaining({ id, headSha, current: false }),
  });
  const history = await get("/history");
  expect(await history.json()).toMatchObject({
    results: [{ id, baseSha, headSha, current: false }],
  });
  const evidence = await get(`/${id}/evidence`);
  expect(await evidence.json()).toMatchObject({
    resultId: id,
    baseSha,
    headSha,
    current: false,
    answer: {
      outcomes: [
        {
          first: { ref: headSha, path: "worker.ts", startLine: 4, endLine: 4 },
        },
      ],
    },
  });
});

async function openVerified({
  subscription = false,
  installed = true,
  state = PrStates.OPEN,
}: { subscription?: boolean; installed?: boolean; state?: PrState } = {}) {
  const opened = await openExplanation(
    undefined,
    {
      providers: Object.values(Providers),
    },
    installed,
  );
  const { fake, provider } = opened;
  await enableExplanation(
    harness.handle,
    subscription ? { route: SUBSCRIPTION_ROUTE } : {},
  );
  if (!subscription) {
    await seedConnection(harness.handle, {
      type: ConnectionTypes.OPENAI,
      state: ConnectionStates.ACTIVE,
      host: "https://api.openai.com",
      secret: "fixture",
      keyProvider: provider,
      keyRef: KEY_REF,
    });
  }
  const facts = { repoId: REPO_ID };
  arrangeFakePullRequest(fake, {
    ...facts,
    info: {
      ...makeFakePullRequestInfo(facts),
      state: state === PrStates.OPEN ? PrStates.OPEN : PrStates.CLOSED,
      merged: state === PrStates.MERGED,
      closedAt: state === PrStates.OPEN ? null : new Date(),
      baseSha,
      headSha,
      additions: 1,
      deletions: 1,
    },
  });
  fake.addCompare(
    { owner: "octo", repo: "hello" },
    { base: baseSha, head: headSha },
    {
      diff: `diff --git a/file.ts b/file.ts
index 1111111..2222222 100644
--- a/file.ts
+++ b/file.ts
@@ -1 +1 @@
-before();
+after();
`,
    },
  );
  return opened;
}

it("lets a reviewer confirm an explanation after merge", async () => {
  const { get, post } = await openVerified({ state: PrStates.MERGED });
  await harness.raw(
    "update pull_request set state='merged', closed_at=now()",
    [],
  );
  const view = await get();
  expect(await view.json()).toMatchObject({ canRequest: true });
  const quoteId = await getEstimate(get);
  const confirmed = await post({ quoteId });
  expect(await confirmed.json()).toMatchObject({ disposition: "queued" });
});

const PASTED_BASE_SHA = "f".repeat(40);

async function setPastedBase(state: PrState) {
  await harness.raw(
    "update pull_request set state=$1, closed_at=case when $1='open' then null else now() end, base_sha=$2",
    [state, PASTED_BASE_SHA],
  );
}

it.each([
  [PrStates.OPEN, PrStates.OPEN],
  [PrStates.OPEN, PrStates.MERGED],
  [PrStates.CLOSED, PrStates.MERGED],
  [PrStates.MERGED, PrStates.MERGED],
] as const)(
  "repairs a URL base for a stored %s PR verified as %s",
  async (stored, state) => {
    const { get, post } = await openVerified({ state, installed: false });
    await setPastedBase(stored);
    expect(await (await get()).json()).toMatchObject({ canRequest: true });
    expect(
      await harness.raw(
        "select state, base_sha, github_head_sha from pull_request",
      ),
    ).toEqual([{ state, base_sha: baseSha, github_head_sha: headSha }]);
    const confirmed = await post({ quoteId: await getEstimate(get) });
    expect(await confirmed.json()).toMatchObject({ disposition: "queued" });
  },
);

it.each([
  "head",
  "base",
  "repository",
  "unmerged close",
  "concurrent edit",
  "outage",
] as const)(
  "keeps a URL base unchanged on a conflicting or missing read due to %s",
  async (reason) => {
    const { get, fake } = await openVerified({
      state: PrStates.MERGED,
      installed: false,
    });
    await setPastedBase(PrStates.MERGED);
    const read = interceptPullRequest(fake);
    read.mockImplementation(async () => {
      if (reason === "outage") {
        return {
          ok: false,
          error: {
            code: GitHubApiErrorCodes.REQUEST_FAILED,
            message: "offline",
          },
        };
      }
      if (reason === "concurrent edit") {
        await harness.raw(
          "update pull_request set row_version=row_version+1, title='Newer edit'",
        );
      }
      const repoId = reason === "repository" ? REPO_ID + 1 : REPO_ID;
      return {
        ok: true,
        value: {
          ...makeFakePullRequestInfo({ repoId }),
          state: PrStates.CLOSED,
          merged: reason !== "unmerged close",
          closedAt: new Date(),
          baseSha: reason === "base" ? PASTED_BASE_SHA : baseSha,
          headSha: reason === "head" ? "c".repeat(40) : headSha,
        },
      };
    });
    expect(await (await get()).json()).toMatchObject({ canRequest: false });
    expect(read).toHaveBeenCalledOnce();
    expect(
      await harness.raw("select base_sha, github_head_sha from pull_request"),
    ).toEqual([{ base_sha: PASTED_BASE_SHA, github_head_sha: headSha }]);
    expect(await harness.raw("select id from explanation_attempt")).toEqual([]);
  },
);

it("requires a fresh answer if a URL base changes under a cached merge", async () => {
  const { get, fake } = await openVerified({
    state: PrStates.MERGED,
    installed: false,
  });
  await setPastedBase(PrStates.MERGED);
  expect(await (await get()).json()).toMatchObject({ canRequest: true });
  await setPastedBase(PrStates.MERGED);
  fake.failOn("fetchPullRequest", FakeFailures.SERVER_ERROR);
  expect(await (await get()).json()).toMatchObject({ canRequest: false });
  expect(fake.listCalls("fetchPullRequest")).toHaveLength(2);
  expect(await harness.raw("select base_sha from pull_request")).toEqual([
    { base_sha: PASTED_BASE_SHA },
  ]);
});

it("keeps the installation base when the brief disagrees", async () => {
  const { get, fake } = await openVerified({ state: PrStates.MERGED });
  await setPastedBase(PrStates.MERGED);
  expect(await (await get()).json()).toMatchObject({ canRequest: false });
  expect(fake.listCalls("fetchPullRequest")).toHaveLength(0);
});

async function mergeWithoutLiveRead() {
  await harness.raw(
    "update pull_request set state='merged', closed_at=now(), github_head_sha=null, github_read_at=null",
    [],
  );
}

it("verifies a missing merged head before allowing a request", async () => {
  const { get, post, fake } = await openVerified({ state: PrStates.MERGED });
  await mergeWithoutLiveRead();
  expect(await (await get()).json()).toMatchObject({ canRequest: true });
  expect(await (await get()).json()).toMatchObject({ canRequest: true });
  expect(fake.listCalls("fetchPullRequest")).toHaveLength(1);
  const confirmed = await post({ quoteId: await getEstimate(get) });
  expect(await confirmed.json()).toMatchObject({ disposition: "queued" });
});

it("leaves the head unknown when GitHub denies the merged pull request", async () => {
  const { get, fake, post } = await openVerified({ state: PrStates.MERGED });
  await mergeWithoutLiveRead();
  fake.failOn("fetchPullRequest", FakeFailures.FORBIDDEN);
  expect(await (await get()).json()).toMatchObject({ canRequest: false });
  expect(await harness.raw("select github_head_sha from pull_request")).toEqual(
    [{ github_head_sha: null }],
  );
  expect((await post({ quoteId })).status).toBe(409);
  expect(await harness.raw("select id from explanation_attempt")).toEqual([]);
});

async function recordUnansweredRead(pullRequestId: PullRequestRowId) {
  await harness.raw(
    "update pull_request set github_read_at=now()-interval '2 days'",
  );
  const store = createLiveReadStore(harness.handle, CTX);
  await store.stampAttempt(pullRequestId, new Date());
  await harness.raw(
    "update pull_request set state='merged', closed_at=now()-interval '1 day'",
  );
}

it.each(["missing", "pre-merge", "unanswered", "verified"])(
  "rejects a different live head when the cached head is %s",
  async (stamp) => {
    const { get, fake, target } = await openVerified({
      state: PrStates.MERGED,
    });
    if (stamp === "missing") {
      await mergeWithoutLiveRead();
    } else if (stamp === "verified") {
      await pushRevision(harness.handle);
      await harness.raw(
        "update pull_request set state='merged', closed_at=now()-interval '1 day'",
      );
    } else if (stamp === "unanswered") {
      await recordUnansweredRead(target.pullRequestId);
    } else {
      await harness.raw(
        "update pull_request set state='merged', closed_at=now(), github_read_at=now()-interval '1 day'",
      );
    }
    arrangeFakePullRequest(fake, {
      repoId: REPO_ID,
      info: {
        ...makeFakePullRequestInfo({ repoId: REPO_ID }),
        state: PrStates.CLOSED,
        merged: true,
        closedAt: new Date(),
        baseSha,
        headSha: "c".repeat(40),
      },
    });
    expect(await (await get()).json()).toMatchObject({ canRequest: false });
    expect(await (await get("/estimate")).json()).toMatchObject({
      available: false,
      reason: "stale",
    });
    expect(fake.listCalls("fetchPullRequest")).toHaveLength(1);
    expect(fake.listCalls("fetchCheckedCompareDiff")).toHaveLength(0);
  },
);

it("keeps the newer commits warning on merge with explanations off", async () => {
  const { app, headers } = await openExplanation();
  await pushRevision(harness.handle);
  const before = await app.request(PULL, { headers });
  expect(await before.json()).toMatchObject({ behind: true });
  const ingest = createIngestRoutines(harness.handle, CTX);
  await ingest.recordState({
    repoId: brandRepoId(BigInt(REPO_ID)),
    prNumber: PR_NUMBER,
    state: PrStates.MERGED,
    baseSha,
    closedAt: new Date(),
    mergedHeadSha: "d".repeat(40),
  });
  const after = await app.request(PULL, { headers });
  expect(await after.json()).toMatchObject({
    state: PrStates.MERGED,
    behind: true,
  });
});

it.each(["open", "merged", "cached"])(
  "queues the verified repository name on a renamed %s PR",
  async (state) => {
    const { get, post } = await openVerified({ state: PrStates.MERGED });
    if (state !== "open") {
      await harness.raw(
        "update pull_request set state='merged', closed_at=now()",
      );
    }
    const cachedQuote = state === "cached" ? await getEstimate(get) : undefined;
    await harness.raw("update pull_request set repo_slug='octo/former'");
    const quoteId = cachedQuote ?? (await getEstimate(get));
    const response = await post({ quoteId });
    const receipt = (await response.json()) as ExplanationAttemptResponse;
    expect(receipt).toMatchObject({ disposition: "queued" });
    const job = await readExplanationJob(harness.handle, BigInt(receipt.id));
    expect(job?.repoSlug).toBe(REPO_SLUG);
  },
);

it.each(["cold", "warm", "expired", "missing head"] as const)(
  "reports a GitHub outage with the merged revision cache %s",
  async (state) => {
    const { get, post, fake } = await openVerified({ state: PrStates.MERGED });
    const quoteId = await getEstimate(get);
    if (state === "missing head") {
      await mergeWithoutLiveRead();
    } else {
      await harness.raw(
        "update pull_request set state='merged', closed_at=now()",
      );
    }
    const warm = state === "warm" || state === "expired";
    if (warm) {
      const past = Date.now() - LIVE_READ_STALE_MS - 1;
      if (state === "expired") {
        vi.useFakeTimers({ toFake: ["Date"] });
        vi.setSystemTime(past);
      }
      try {
        await get();
      } finally {
        vi.useRealTimers();
      }
    }
    const before = fake.listCalls("fetchPullRequest").length;
    fake.failOn("fetchPullRequest", FakeFailures.SERVER_ERROR);
    const estimate = await get("/estimate");
    expect(await estimate.json()).toMatchObject({
      available: false,
      reason: "unavailable",
    });
    const response = await post({ quoteId });
    expect(response.status).toBe(502);
    expect(await response.json()).toMatchObject({ code: "github-unavailable" });
    expect(fake.listCalls("fetchPullRequest")).toHaveLength(before + 2);
    expect(await harness.raw("select id from explanation_attempt")).toEqual([]);
  },
);

it.each(["fetchCheckedCompareDiff", "fetchMergeBase"] as const)(
  "reports GitHub unavailable when confirmation loses %s",
  async (operation) => {
    const { get, post, fake } = await openVerified({ state: PrStates.MERGED });
    await harness.raw(
      "update pull_request set state='merged', closed_at=now()",
    );
    const quoteId = await getEstimate(get);
    fake.failOn(operation, FakeFailures.RATE_LIMITED);
    const response = await post({ quoteId });
    expect(response.status).toBe(502);
    expect(await response.json()).toMatchObject({ code: "github-unavailable" });
    expect(await harness.raw("select id from explanation_attempt")).toEqual([]);
  },
);

it.each([FakeFailures.SERVER_ERROR, FakeFailures.RATE_LIMITED])(
  "keeps a saved answer usable on %s without allowing a run",
  async (failure) => {
    const { get, post, putSavedItem, fake, target } = await openVerified({
      state: PrStates.MERGED,
    });
    const id = await seedResult(harness, target);
    await harness.raw(
      "update pull_request set state='merged', closed_at=now()",
    );
    fake.failOn("fetchPullRequest", failure);
    expect(await (await get()).json()).toMatchObject({
      state: "current",
      result: { id },
      canRequest: false,
    });
    expect((await putSavedItem(`${id}:1`)).status).toBe(200);
    expect(await (await get("/estimate")).json()).toMatchObject({
      available: false,
      reason: "unavailable",
    });
    expect((await post({ quoteId })).status).toBe(502);
    expect(fake.listCalls("fetchCheckedCompareDiff")).toHaveLength(0);
    expect(
      await harness.raw(
        "select id from explanation_attempt where state='waiting'",
      ),
    ).toEqual([]);
  },
);

it("does not restore a saved answer after a merged read is denied", async () => {
  const { get, putSavedItem, fake, target } = await openVerified({
    state: PrStates.MERGED,
  });
  const id = await seedResult(harness, target);
  await harness.raw("update pull_request set state='merged', closed_at=now()");
  fake.failOn("fetchPullRequest", FakeFailures.FORBIDDEN);
  expect(await (await get()).json()).toMatchObject({
    state: "historical",
    canRequest: false,
  });
  expect((await putSavedItem(`${id}:1`)).status).toBe(404);
});

function interceptPullRequest(fake: FakeGitHub) {
  const bind = fake.bindReviewerGitHub.bind(fake);
  const read = vi.fn<RepoReader["fetchPullRequest"]>();
  vi.spyOn(fake, "bindReviewerGitHub").mockImplementation((...args) => {
    const viewer = bind(...args);
    return {
      ...viewer,
      forRepo(repo) {
        return { ...viewer.forRepo(repo), fetchPullRequest: read };
      },
    };
  });
  return read;
}

async function openSavedMerge() {
  const opened = await openVerified({ state: PrStates.MERGED });
  const id = await seedResult(harness, opened.target);
  await harness.raw("update pull_request set state='merged', closed_at=now()");
  const read = interceptPullRequest(opened.fake);
  const merged = {
    ...makeFakePullRequestInfo({ repoId: REPO_ID }),
    state: PrStates.CLOSED,
    merged: true,
    closedAt: new Date(),
    baseSha,
    headSha,
  };
  return { ...opened, read, id, merged };
}

it("accepts the same estimate after GitHub recovers before expiry", async () => {
  const { get, post, fake } = await openVerified({ state: PrStates.MERGED });
  await harness.raw("update pull_request set state='merged', closed_at=now()");
  const quoteId = await getEstimate(get);
  const read = interceptPullRequest(fake);
  read.mockResolvedValueOnce({
    ok: false,
    error: { code: GitHubApiErrorCodes.REQUEST_FAILED, message: "outage" },
  });
  const failed = await post({ quoteId });
  expect(failed.status).toBe(502);
  vi.mocked(fake.bindReviewerGitHub).mockRestore();
  const retried = await post({ quoteId });
  expect(retried.status).toBe(200);
  expect(
    await harness.raw(
      "select id from explanation_attempt where origin='reviewer'",
    ),
  ).toHaveLength(1);
});

it("aborts a stalled merged read and retains a saved result", async () => {
  const { get, read, id, merged } = await openSavedMerge();
  const pending = Promise.withResolvers<Response>();
  const transport = vi.fn<typeof fetch>(() => pending.promise);
  const octokit = createUserOctokit("fixture", {
    fetch: transport,
    throttle: false,
  });
  read.mockImplementationOnce((prNumber, signal) =>
    fetchPullRequest(
      octokit,
      { owner: "octo", repo: "hello", prNumber },
      signal,
    ),
  );
  const request = get();
  try {
    const answer = await request;
    expect(transport).toHaveBeenCalledOnce();
    expect(read.mock.calls[0]?.[1]?.aborted).toBe(true);
    expect(await answer.json()).toMatchObject({
      state: "current",
      result: { id },
      canRequest: false,
    });
  } finally {
    pending.resolve(new Response(null, { status: 401 }));
    await request;
  }
  read.mockResolvedValueOnce({ ok: true, value: merged });
  expect(await (await get()).json()).toMatchObject({ canRequest: true });
  expect(read).toHaveBeenCalledTimes(2);
}, 5000);

it.each(["denial", "different base", "lost update"])(
  "keeps a %s through an outage until GitHub reconfirms",
  async (reason) => {
    const { get, read, merged, id, putSavedItem } = await openSavedMerge();
    if (reason === "denial") {
      read.mockResolvedValueOnce({
        ok: false,
        error: { code: GitHubApiErrorCodes.FORBIDDEN, message: "denied" },
      });
    } else if (reason === "different base") {
      read.mockResolvedValueOnce({
        ok: true,
        value: { ...merged, baseSha: "e".repeat(40) },
      });
    } else {
      await harness.raw(
        "update pull_request set github_read_at=now()+interval '1 day'",
      );
      read.mockResolvedValueOnce({
        ok: true,
        value: { ...merged, headSha: "d".repeat(40) },
      });
    }
    read.mockResolvedValue({
      ok: false,
      error: { code: GitHubApiErrorCodes.RATE_LIMITED, message: "limited" },
    });
    const refused = { state: "historical", canRequest: false };
    expect(await (await get()).json()).toMatchObject(refused);
    expect(await (await get()).json()).toMatchObject(refused);
    expect((await putSavedItem(`${id}:1`)).status).toBe(404);
    read.mockResolvedValueOnce({ ok: true, value: merged });
    expect(await (await get()).json()).toMatchObject({
      state: "current",
      canRequest: true,
      result: { id },
    });
    expect((await putSavedItem(`${id}:1`)).status).toBe(200);
    expect(read).toHaveBeenCalledTimes(4);
  },
);

it("isolates a refused merged read from another credential", async () => {
  const { get, app, provider, read, id } = await openSavedMerge();
  read.mockResolvedValueOnce({
    ok: false,
    error: { code: GitHubApiErrorCodes.NOT_FOUND, message: "missing" },
  });
  read.mockResolvedValue({
    ok: false,
    error: { code: GitHubApiErrorCodes.REQUEST_FAILED, message: "unavailable" },
  });
  expect(await (await get()).json()).toMatchObject({ state: "historical" });
  const token = await seedApiToken(
    harness.handle,
    provider,
    AccessLevels.EXTERNAL_WRITE,
  );
  const other = await app.request(ROOT + SPAN, {
    headers: { authorization: `Bearer ${token}` },
  });
  expect(await other.json()).toMatchObject({
    state: "current",
    result: { id },
    canRequest: false,
  });
  expect(await (await get()).json()).toMatchObject({ state: "historical" });
});

it("keeps a denial at estimate time through the next outage", async () => {
  const { get, read, merged } = await openSavedMerge();
  read.mockResolvedValueOnce({ ok: true, value: merged });
  read.mockResolvedValueOnce({
    ok: false,
    error: { code: GitHubApiErrorCodes.FORBIDDEN, message: "denied" },
  });
  read.mockResolvedValue({
    ok: false,
    error: { code: GitHubApiErrorCodes.REQUEST_FAILED, message: "offline" },
  });
  expect(await (await get()).json()).toMatchObject({ state: "current" });
  expect(await (await get("/estimate")).json()).toMatchObject({
    available: false,
  });
  expect(await (await get()).json()).toMatchObject({
    state: "historical",
    canRequest: false,
  });
});

it.each([GitHubApiErrorCodes.FORBIDDEN, GitHubApiErrorCodes.NOT_FOUND])(
  "restores saved outcomes after a closed PR recovers from %s",
  async (code) => {
    const { get, putSavedItem, read, merged, id } = await openSavedMerge();
    await harness.raw(
      "update pull_request set state='closed', closed_at=now()",
    );
    const closed = { ...merged, merged: false };
    read.mockResolvedValueOnce({
      ok: false,
      error: { code, message: "denied" },
    });
    read.mockResolvedValueOnce({ ok: true, value: closed });
    read.mockResolvedValue({
      ok: false,
      error: { code: GitHubApiErrorCodes.REQUEST_FAILED, message: "offline" },
    });
    const saved = { state: "current", canRequest: false, result: { id } };
    expect(await (await get()).json()).toMatchObject({ state: "historical" });
    const recovered = await get();
    expect(await recovered.json()).toMatchObject(saved);
    const duringOutage = await get();
    expect(await duringOutage.json()).toMatchObject(saved);
    expect((await putSavedItem(`${id}:1`)).status).toBe(200);
    expect(await (await get("/estimate")).json()).toMatchObject({
      available: false,
    });
    read.mockResolvedValueOnce({ ok: true, value: merged });
    expect(await (await get()).json()).toMatchObject({ canRequest: true });
    expect(read).toHaveBeenCalledTimes(6);
  },
);

it.each([PrStates.MERGED, PrStates.CLOSED])(
  "keeps a newer refusal over a late %s read",
  async (state) => {
    const { get, read, merged } = await openSavedMerge();
    const isMerged = state === PrStates.MERGED;
    if (!isMerged) {
      await harness.raw(
        "update pull_request set state='closed', closed_at=now()",
      );
    }
    const started = Promise.withResolvers<void>();
    const pending = Promise.withResolvers<Awaited<ReturnType<typeof read>>>();
    read.mockImplementationOnce(() => {
      started.resolve();
      return pending.promise;
    });
    read.mockResolvedValueOnce({
      ok: false,
      error: { code: GitHubApiErrorCodes.FORBIDDEN, message: "denied" },
    });
    const earlier = get();
    await started.promise;
    const denied = await get();
    pending.resolve({ ok: true, value: { ...merged, merged: isMerged } });
    read.mockResolvedValue({
      ok: false,
      error: { code: GitHubApiErrorCodes.REQUEST_FAILED, message: "offline" },
    });
    expect(await denied.json()).toMatchObject({ state: "historical" });
    expect(await (await earlier).json()).toMatchObject({
      state: "historical",
      canRequest: false,
    });
    expect(await (await get()).json()).toMatchObject({
      state: "historical",
      canRequest: false,
    });
  },
);

it.each([
  ["evidence", 401],
  ["save", 401],
  ["confirm", 401],
  ["unavailable", 502],
  ["misconfigured", 500],
] as const)(
  "honors slow renewal on merged %s",
  async (operation, status) => {
    const { get, post, fake, target, putSavedItem } = await openVerified({
      state: PrStates.MERGED,
    });
    const id = await seedResult(harness, target);
    const quoteId = await getEstimate(get);
    await harness.raw(
      "update pull_request set state='merged', closed_at=now()",
    );
    stubRefusedTokenRefresh();
    const refuse = globalThis.fetch;
    const delay = LIVE_READ_WAIT_MS + 100;
    const refresh = vi.fn(async (input: string | URL | Request) => {
      await new Promise((resolve) => setTimeout(resolve, delay));
      if (operation === "unavailable") {
        return new Response(null, { status: 502 });
      }
      if (operation === "misconfigured") {
        return Response.json({ error: "incorrect_client_credentials" });
      }
      return refuse(input);
    });
    vi.stubGlobal("fetch", refresh);
    fake.failOn("fetchPullRequest", FakeFailures.UNAUTHORIZED);

    async function sendRequest() {
      if (operation === "confirm") {
        return post({ quoteId });
      }
      if (operation === "save") {
        return putSavedItem(`${id}:1`);
      }
      return get(`/${id}/evidence`);
    }
    const response = await sendRequest();
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(response.status).toBe(status);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await response.json()).not.toHaveProperty("answer");
    const sessions = await harness.raw("select id from auth_session");
    expect(sessions).toHaveLength(status === 401 ? 0 : 1);
    expect(
      await harness.raw("select id from explanation_attempt"),
    ).toHaveLength(1);
  },
  8000,
);

it.each([true, false])(
  "repairs a missed merge on a closed row with installation %s",
  async (installed) => {
    const { get, post } = await openVerified({
      state: PrStates.MERGED,
      installed,
    });
    await harness.raw(
      "update pull_request set state='closed', closed_at=now(), github_head_sha=null",
    );
    expect(await (await get()).json()).toMatchObject({ canRequest: true });
    const quoteId = await getEstimate(get);
    expect((await post({ quoteId })).status).toBe(200);
    expect(
      await harness.raw("select state, github_head_sha from pull_request"),
    ).toEqual([{ state: "merged", github_head_sha: headSha }]);
    expect(await harness.raw("select origin from explanation_attempt")).toEqual(
      [{ origin: "reviewer" }],
    );
  },
);

it("honors a direct bearer estimate after a missed reopen and merge", async () => {
  const { app, post, provider } = await openVerified({
    state: PrStates.MERGED,
  });
  const token = await seedApiToken(
    harness.handle,
    provider,
    AccessLevels.EXTERNAL_WRITE,
  );
  const headers = { authorization: `Bearer ${token}` };
  await harness.raw("update pull_request set state='closed', closed_at=now()");
  const quoteId = await getEstimate((path) =>
    app.request(ROOT + path + SPAN, { headers }),
  );
  const first = await post({ quoteId }, headers);
  expect(first.status).toBe(200);
  const second = await post({ quoteId }, headers);
  expect(second.status).toBe(200);
  expect(await harness.raw("select id from explanation_attempt")).toHaveLength(
    1,
  );
});

it("repairs a missed merge between quote and confirmation", async () => {
  const { get, post } = await openVerified({ state: PrStates.MERGED });
  const quoteId = await getEstimate(get);
  await harness.raw(
    "update pull_request set state='closed', closed_at=now(), github_head_sha=null",
  );
  expect((await post({ quoteId })).status).toBe(200);
  expect(await harness.raw("select state from pull_request")).toEqual([
    { state: "merged" },
  ]);
});

it("rechecks the live head after repairing a closed row", async () => {
  const { get, post, fake } = await openVerified({ state: PrStates.MERGED });
  await harness.raw("update pull_request set state='closed', closed_at=now()");
  const quoteId = await getEstimate(get);
  fake.failOn("fetchPullRequest", FakeFailures.FORBIDDEN);
  expect((await post({ quoteId })).status).toBe(409);
  expect(await harness.raw("select id from explanation_attempt")).toEqual([]);
});

it("withholds a quote if GitHub contradicts the repaired merge", async () => {
  const { get, fake, read, merged } = await openSavedMerge();
  await harness.raw("update pull_request set state='closed', closed_at=now()");
  read.mockResolvedValueOnce({ ok: true, value: merged });
  read.mockResolvedValueOnce({ ok: true, value: { ...merged, merged: false } });
  expect(await (await get("/estimate")).json()).toMatchObject({
    available: false,
    reason: "stale",
  });
  expect(read).toHaveBeenCalledTimes(2);
  expect(fake.listCalls("fetchCheckedCompareDiff")).toHaveLength(0);
});

it("keeps a newer closure over an older merge read", async () => {
  const { get, fake } = await openVerified({ state: PrStates.MERGED });
  await harness.raw(
    "update pull_request set state='closed', closed_at=now(), github_updated_at='2026-02-01T00:00:00Z'",
  );
  expect(await (await get("/estimate")).json()).toMatchObject({
    available: false,
  });
  expect(fake.listCalls("fetchCheckedCompareDiff")).toHaveLength(0);
  expect(await harness.raw("select state from pull_request")).toEqual([
    { state: "closed" },
  ]);
});

it.each(["page", "history", "evidence", "estimate", "confirm", "save"])(
  "requires sign-in on the same merged %s request that loses its grant",
  async (operation) => {
    const { get, fake, post, target, putSavedItem } = await openVerified({
      state: PrStates.MERGED,
    });
    const id = await seedResult(harness, target);
    const quoteId = await getEstimate(get);
    await harness.raw(
      "update pull_request set state='merged', closed_at=now()",
    );
    stubRefusedTokenRefresh();
    fake.failOn("fetchPullRequest", FakeFailures.UNAUTHORIZED);
    const requests = new Map([
      ["page", () => get()],
      ["history", () => get("/history")],
      ["evidence", () => get(`/${id}/evidence`)],
      ["estimate", () => get("/estimate")],
      ["confirm", () => post({ quoteId })],
      ["save", () => putSavedItem(`${id}:1`)],
    ]);
    const send = requests.get(operation);
    expect.assert(send);
    const response = await send();
    expect(response.status).toBe(401);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect((await get()).status).toBe(401);
  },
);

it.each([
  "fetchPullRequest",
  "fetchCheckedCompareDiff",
  "fetchMergeBase",
  "fetchRepoFile",
] as const)(
  "refuses a confirmed merge when renewal fails during %s",
  async (operation) => {
    const { get, fake, post } = await openVerified({ state: PrStates.MERGED });
    await harness.raw(
      "update pull_request set state='merged', closed_at=now()",
    );
    const quoteId = await getEstimate(get);
    stubRefusedTokenRefresh();
    fake.failOn(operation, FakeFailures.UNAUTHORIZED);
    expect((await post({ quoteId })).status).toBe(401);
    expect(await harness.raw("select id from explanation_attempt")).toEqual([]);
  },
);

it("keeps the session when a merged PR token renewal is unavailable", async () => {
  const { get, fake } = await openVerified({ state: PrStates.MERGED });
  await getEstimate(get);
  await harness.raw("update pull_request set state='merged', closed_at=now()");
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => new Response(null, { status: 502 })),
  );
  fake.failOn("fetchPullRequest", FakeFailures.UNAUTHORIZED);
  expect((await get("/history")).status).toBe(502);
  expect(await harness.raw("select id from auth_session")).toHaveLength(1);
});

it.each([true, false])(
  "stores the final PR facts on same-head merge with installation %s",
  async (installed) => {
    const { get, post, app, headers } = await openVerified({
      state: PrStates.MERGED,
      installed,
    });
    await harness.raw(
      "update pull_request set title='Draft title', draft=true, github_updated_at='2025-12-01T00:00:00Z'",
    );
    const response = await post({ quoteId: await getEstimate(get) });
    expect(await response.json()).toMatchObject({ disposition: "queued" });
    const result = await app.request(PULL, { headers });
    expect(await result.json()).toMatchObject({
      state: "merged",
      title: "A pull request",
      draft: false,
      appInstalled: installed,
      authorLogin: "octocat",
    });
    const timestamp = installed ? "2025-12-01" : "2026-01-01";
    expect(
      await harness.raw(
        "select github_updated_at=$1::timestamptz as correct from pull_request",
        [timestamp + "T00:00:00Z"],
      ),
    ).toEqual([{ correct: true }]);
  },
);

it("repairs a URL merge that retained draft metadata at the same head", async () => {
  const { get, app, headers } = await openVerified({
    state: PrStates.MERGED,
    installed: false,
  });
  await harness.raw(
    "update pull_request set state='merged', closed_at=now(), title='Draft title', draft=true, github_updated_at='2025-12-01T00:00:00Z'",
  );
  expect(await (await get()).json()).toMatchObject({ canRequest: true });
  const meta = await app.request(PULL, { headers });
  expect(await meta.json()).toMatchObject({
    state: "merged",
    title: "A pull request",
    draft: false,
  });
});

it("ends both channels when a bearer token loses its grant", async () => {
  const { get, app, fake, provider, target } = await openVerified({
    state: PrStates.MERGED,
  });
  const id = await seedResult(harness, target);
  const token = await seedApiToken(
    harness.handle,
    provider,
    AccessLevels.EXTERNAL_WRITE,
  );
  const headers = { authorization: `Bearer ${token}` };
  const path = ROOT + "/" + id + "/evidence" + SPAN;
  expect((await app.request(path, { headers })).status).toBe(200);
  await harness.raw("update pull_request set state='merged', closed_at=now()");
  stubRefusedTokenRefresh();
  fake.failOn("fetchPullRequest", FakeFailures.UNAUTHORIZED);
  expect((await app.request(path, { headers })).status).toBe(401);
  expect((await get()).status).toBe(401);
});

it("refuses to freeze older merge facts over a newer URL read", async () => {
  const { get, post } = await openVerified({
    state: PrStates.MERGED,
    installed: false,
  });
  const quoteId = await getEstimate(get);
  await harness.raw(
    "update pull_request set title='Newer title', github_updated_at='2026-01-02T00:00:00Z'",
  );
  expect((await post({ quoteId })).status).toBe(409);
  expect(await harness.raw("select title,state from pull_request")).toEqual([
    { title: "Newer title", state: "open" },
  ]);
  expect(await harness.raw("select id from explanation_attempt")).toEqual([]);
});

it("records a live merge before an older API can requeue the job", async () => {
  const { get, post } = await openVerified({ state: PrStates.MERGED });
  const quoteId = await getEstimate(get);
  const confirmed = await post({ quoteId });
  expect(await confirmed.json()).toMatchObject({ disposition: "queued" });
  expect(
    await harness.raw(
      "select state, closed_at is not null as closed from pull_request",
    ),
  ).toEqual([{ state: "merged", closed: true }]);
});

it("replaces a waiting automatic run before the merge webhook arrives", async () => {
  const { get, post } = await openVerified({ state: PrStates.MERGED });
  await enableExplanation(harness.handle, { mode: ExplanationModes.AUTOMATIC });
  const quoteId = await getEstimate(get);
  const first = await post({ quoteId });
  expect(await first.json()).toMatchObject({ disposition: "queued" });
  await makeAttemptAutomatic();
  const second = await post({ quoteId });
  expect(await second.json()).toMatchObject({ disposition: "queued" });
  expect(
    await harness.raw(
      "select origin, state from explanation_attempt order by id",
    ),
  ).toEqual([
    { origin: "automatic", state: "failed" },
    { origin: "reviewer", state: "waiting" },
  ]);
});

it("refuses an unmerged closure even before the webhook arrives", async () => {
  const { get, fake } = await openVerified({ state: PrStates.CLOSED });
  const quote = await get("/estimate");
  expect(await quote.json()).toMatchObject({ available: false });
  expect(fake.listCalls("fetchCheckedCompareDiff")).toHaveLength(0);
});

it("keeps the action hidden on a pull request closed without merging", async () => {
  const { get, post } = await openVerified({ state: PrStates.CLOSED });
  await harness.raw(
    "update pull_request set state='closed', closed_at=now()",
    [],
  );
  const view = await get();
  expect(await view.json()).toMatchObject({ canRequest: false });
  expect((await post({ quoteId })).status).toBe(403);
});

it("refreshes a head cached before a missed push and merge", async () => {
  const { get, post, fake } = await openVerified({ state: PrStates.MERGED });
  await pushRevision(harness.handle);
  await harness.raw(
    "update pull_request set state='merged', closed_at=now(), github_read_at=now()-interval '1 day'",
  );
  expect(await (await get()).json()).toMatchObject({ canRequest: true });
  expect(await (await get()).json()).toMatchObject({ canRequest: true });
  expect(fake.listCalls("fetchPullRequest")).toHaveLength(1);
  const confirmed = await post({ quoteId: await getEstimate(get) });
  expect(await confirmed.json()).toMatchObject({ disposition: "queued" });
});

it("retries a merged head after an unanswered read advanced the stamp", async () => {
  const { get, target, fake } = await openVerified({ state: PrStates.MERGED });
  await pushRevision(harness.handle);
  await recordUnansweredRead(target.pullRequestId);
  expect(await (await get()).json()).toMatchObject({ canRequest: true });
  expect(await (await get()).json()).toMatchObject({ canRequest: true });
  expect(fake.listCalls("fetchPullRequest")).toHaveLength(1);
});

it("retries a merged read that lost to a newer stamp", async () => {
  const { get, fake } = await openVerified({ state: PrStates.MERGED });
  await pushRevision(harness.handle);
  await harness.raw(
    "update pull_request set state='merged', closed_at=now(), github_read_at=now()+interval '1 day'",
  );
  expect(await (await get()).json()).toMatchObject({ canRequest: false });
  await harness.raw(
    "update pull_request set github_read_at=now()-interval '1 second'",
  );
  expect(await (await get()).json()).toMatchObject({ canRequest: true });
  expect(fake.listCalls("fetchPullRequest")).toHaveLength(2);
});

it("quotes a checked comparison without queuing a run or revealing source", async () => {
  const { get, fake } = await openVerified();
  const response = await get("/estimate");
  expect(await response.json()).toEqual({
    available: true,
    quoteId: expect.stringMatching(/^[a-f0-9]{64}$/),
    expiresAt: expect.any(String),
    inputTokens: expect.any(Number),
    maxOutputTokens: 16_000,
    route: { provider: "openai", model: "gpt-6.3-astra", effort: "medium" },
  });
  expect(fake.listCalls("fetchCheckedCompareDiff")).toHaveLength(1);
  expect(await harness.raw("select id from explanation_attempt", [])).toEqual(
    [],
  );
});

it("quotes a host subscription without an API key", async () => {
  const { get, post } = await openVerified({ subscription: true });
  const response = await get("/estimate");
  const estimate = await response.json();
  expect(estimate).toMatchObject({
    available: true,
    route: {
      provider: "claude-code",
      model: "claude-opus-5-5",
      effort: "medium",
    },
  });
  const quoteId = await getEstimate(get);
  const confirmed = await post({ quoteId });
  expect(await confirmed.json()).toMatchObject({ disposition: "queued" });
  await enableExplanation(harness.handle);
  const changed = await post({ quoteId });
  expect(changed.status).toBe(409);
  expect(
    await harness.raw("select id from explanation_attempt", []),
  ).toHaveLength(1);
});

it("quotes tokens for an API request, which is stored in bytes", async () => {
  const { get, post } = await openVerified();
  const response = await get("/estimate");
  const estimate: unknown = await response.json();
  const id = await getEstimate(get);
  await post({ quoteId: id });
  const [stored] = await harness.raw(
    "select (inputs::jsonb->'inputs'->>'inputTokens')::int as bytes from explanation_attempt",
    [],
  );
  expect(estimate).toMatchObject({
    inputTokens: Math.ceil(Number(stored?.["bytes"]) / 2),
  });
});

async function getEstimate(
  get: Awaited<ReturnType<typeof openVerified>>["get"],
) {
  const response = await get("/estimate");
  const quote: unknown = await response.json();
  if (
    !quote ||
    typeof quote !== "object" ||
    !("quoteId" in quote) ||
    typeof quote.quoteId !== "string"
  ) {
    throw new Error("Missing quote");
  }
  return quote.quoteId;
}

it("gives a confirmed request an hour in the queue", async () => {
  const { get, post } = await openVerified();
  const quoteId = await getEstimate(get);
  const confirmedAt = Date.now();
  expect((await post({ quoteId })).status).toBe(200);
  const [row] = await harness.raw(
    "select inputs::jsonb ->> 'expiresAt' as expires_at from explanation_attempt",
    [],
  );
  const expiresAt = Date.parse(String(row?.["expires_at"]));
  expect(expiresAt - confirmedAt).toBeGreaterThanOrEqual(3_600_000);
});

it("joins duplicate confirmations on the same queued job", async () => {
  const { get, post } = await openVerified();
  const id = await getEstimate(get);
  const responses = await Promise.all([
    post({ quoteId: id }),
    post({ quoteId: id }),
  ]);
  const attempts = await Promise.all(
    responses.map((response) => response.json()),
  );
  expect(attempts).toEqual(
    expect.arrayContaining(
      ["queued", "joined"].map((disposition) =>
        expect.objectContaining({ state: "waiting", id: "1", disposition }),
      ),
    ),
  );
  expect(await (await get()).json()).toMatchObject({
    attempt: { id: "1", state: "waiting" },
  });
  await seedRevision(harness.handle, '{"pr":{"title":"Replacement"}}');
  expect(await (await get()).json()).not.toHaveProperty("attempt");
  expect(
    await harness.raw("select id from explanation_attempt", []),
  ).toHaveLength(1);
});

it("refuses a tampered quote, changed settings or another credential", async () => {
  const { get, post, provider } = await openVerified();
  const expectExpired = async (response: Response) => {
    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({
      code: "explanation-estimate-expired",
    });
  };
  const id = await getEstimate(get);
  const token = await seedApiToken(
    harness.handle,
    provider,
    AccessLevels.EXTERNAL_WRITE,
  );
  const other = await post(
    { quoteId: id },
    { authorization: `Bearer ${token}` },
  );
  await expectExpired(other);
  const tampered = id.slice(0, -1) + (id.endsWith("0") ? "1" : "0");
  await expectExpired(await post({ quoteId: tampered }));
  await expectExpired(await post({ quoteId: "0".repeat(64) }));
  await enableExplanation(harness.handle);
  await expectExpired(await post({ quoteId: id }));
  expect(await harness.raw("select id from explanation_attempt", [])).toEqual(
    [],
  );
});

const quoteId = "e".repeat(64);
const estimate = {
  available: true,
  quoteId,
  expiresAt: "2099-01-01T00:00:00.000Z",
  inputTokens: 123,
  maxOutputTokens: 4000,
} as const;
function stubServices() {
  return {
    quote: vi.fn<ExplanationServices["quote"]>().mockResolvedValue(estimate),
    submit: vi.fn<ExplanationServices["submit"]>(),
  };
}

it("withholds a result that rests on more than the stored request", async () => {
  const { get, target } = await openExplanation();
  await enableExplanation(harness.handle);
  const id = await seedResult(harness, target, true);
  const show = await get();
  expect(await show.json()).not.toHaveProperty("result");
  const history = await get("/history");
  expect(await history.json()).toEqual({ results: [] });
  expect((await get(`/${id}/evidence`)).status).toBe(404);
});

it("quotes only the current Brief and never submits from a GET", async () => {
  const services = stubServices();
  const { get, target } = await openExplanation(services);
  const disabled = await get("/estimate");
  expect(await disabled.json()).toEqual({
    available: false,
    reason: "disabled",
  });
  expect(services.quote).not.toHaveBeenCalled();
  await enableExplanation(harness.handle);
  const view = await get();
  expect(await view.json()).toMatchObject({ canRequest: true });
  expect(services.quote).not.toHaveBeenCalled();
  const response = await get("/estimate");
  expect(await response.json()).toEqual(estimate);
  expect(services.quote).toHaveBeenCalledWith(
    expect.objectContaining({ prNumber: PR_NUMBER }),
    target,
    { base: baseSha, head: headSha },
  );
  await pushRevision(harness.handle);
  const stale = await get("/estimate");
  expect(await stale.json()).toEqual({ available: false, reason: "stale" });
  expect(services.quote).toHaveBeenCalledTimes(1);
  expect(services.submit).not.toHaveBeenCalled();
});

it("says how many calls an explanation in parts takes", async () => {
  const services = stubServices();
  const split = { ...estimate, calls: 4 };
  services.quote.mockResolvedValue(split);
  const { get } = await openExplanation(services);
  await enableExplanation(harness.handle);
  const response = await get("/estimate");
  expect(await response.json()).toEqual(split);
});

it("submits the confirmed quote and returns only the shared attempt", async () => {
  const services = stubServices();
  const startedAt = new Date("2026-01-02T03:04:05.000Z");
  services.submit.mockResolvedValue({
    ok: true,
    value: {
      id: 9007199254740993n,
      state: "waiting",
      startedAt,
      disposition: "queued",
    },
  });
  const { post, target } = await openExplanation(services);
  await enableExplanation(harness.handle);
  const response = await post({ quoteId });
  expect(response.status).toBe(200);
  expect(response.headers.get("cache-control")).toBe("no-store");
  expect(await response.json()).toMatchObject({
    id: "9007199254740993",
    state: "waiting",
    startedAt: startedAt.toISOString(),
    elapsedMs: expect.any(Number),
  });
  expect(services.submit).toHaveBeenCalledWith(
    expect.objectContaining({ prNumber: PR_NUMBER }),
    target,
    { base: baseSha, head: headSha },
    quoteId,
  );
  expect(services.quote).not.toHaveBeenCalled();
});

it("reports an attempt that is still waiting", async () => {
  const { get, target, grantId } = await openExplanation();
  await enableExplanation(harness.handle);
  const id = await seedAttempt(harness.handle, target, grantId);
  const response = await get(`/requests/${id}`);
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({
    id,
    state: "waiting",
    startedAt: expect.any(String),
    elapsedMs: expect.any(Number),
  });
});

it.each([
  FakeFailures.RATE_LIMITED,
  FakeFailures.SERVER_ERROR,
  FakeFailures.FORBIDDEN,
])(
  "polls merged attempt status without rechecking the PR during %s",
  async (failure) => {
    const { get, post, fake } = await openVerified({ state: PrStates.MERGED });
    const response = await post({ quoteId: await getEstimate(get) });
    const receipt = (await response.json()) as ExplanationAttemptResponse;
    expect(receipt.disposition).toBe("queued");
    const path = `/requests/${receipt.id}`;
    fake.failOn("fetchPullRequest", failure);
    const before = fake.listCalls("fetchPullRequest").length;
    for (let poll = 0; poll < 5; poll++) {
      const status = await get(path);
      expect(status.status).toBe(200);
      expect(await status.json()).toMatchObject({
        id: receipt.id,
        state: "waiting",
      });
    }
    expect(fake.listCalls("fetchPullRequest")).toHaveLength(before);
    expect(await (await get()).json()).toMatchObject({ canRequest: false });
    expect(fake.listCalls("fetchPullRequest")).toHaveLength(before + 1);
    await enableExplanation(harness.handle, { repositories: [] });
    expect((await get(path)).status).toBe(404);
  },
);

it("reports safe terminal status only while the repository is covered", async () => {
  const { get, target, grantId } = await openExplanation();
  await enableExplanation(harness.handle);
  const id = await seedAttempt(harness.handle, target, grantId);
  const path = `/requests/${id}`;
  await harness.raw(
    "update explanation_attempt set state='failed', failure='budget', completed_at=created_at+interval '2 seconds' where id=$1",
    [id],
  );
  expect(await (await get(path)).json()).toEqual({
    id,
    state: "failed",
    startedAt: expect.any(String),
    elapsedMs: 2000,
    reason: "budget",
  });
  await harness.raw(
    "update explanation_attempt set failure='internal details' where id=$1",
    [id],
  );
  expect(await (await get(path)).json()).not.toHaveProperty("reason");
  await enableExplanation(harness.handle, { repositories: [] });
  expect((await get(path)).status).toBe(404);
});

it("rejects ambiguous row IDs before looking up status or evidence", async () => {
  const { get } = await openExplanation();
  for (const id of ["0", "-1", "01", "1e3", "9223372036854775808"]) {
    const evidence = await get(`/${id}/evidence`);
    const attempt = await get(`/requests/${id}`);
    expect(evidence.status).toBe(400);
    expect(attempt.status).toBe(400);
  }
  const absent = await get("/requests/9223372036854775807");
  expect(absent.status).toBe(404);
});

it("requires external write scope and a strict lowercase quote", async () => {
  const services = stubServices();
  const { post, provider } = await openExplanation(services);
  await enableExplanation(harness.handle);
  const token = await seedApiToken(
    harness.handle,
    provider,
    AccessLevels.PRIVATE_WRITE,
  );
  const denied = await post({ quoteId }, { authorization: `Bearer ${token}` });
  expect(denied.status).toBe(403);
  expect(await denied.json()).toMatchObject({ code: "scope-exceeded" });
  for (const body of [
    {},
    { quoteId, extra: true },
    { quoteId: quoteId.toUpperCase() },
    { quoteId: quoteId.slice(1) },
    { quoteId: quoteId + "0" },
  ]) {
    const response = await post(body);
    expect(response.status).toBe(400);
  }
  expect(services.submit).not.toHaveBeenCalled();
});

it("accepts no automatic origin over HTTP", async () => {
  const { get, post, app, headers } = await openVerified();
  await enableExplanation(harness.handle, { mode: ExplanationModes.AUTOMATIC });
  const id = await getEstimate(get);
  const origin = ExplanationOrigins.AUTOMATIC;
  const forged = [
    { origin },
    { caller: { origin } },
    { quoteId: id, origin },
    { quoteId: id, caller: { origin } },
  ];
  for (const body of forged) {
    expect((await post(body)).status).toBe(400);
  }
  expect((await post({ quoteId: id }, {})).status).toBe(401);
  expect(await harness.raw("select id from explanation_attempt")).toEqual([]);

  const named = await app.request(`${ROOT}/requests${SPAN}&origin=${origin}`, {
    method: "POST",
    headers: {
      ...headers,
      ...SAME_ORIGIN_HEADERS,
      "content-type": "application/json",
      "x-explanation-origin": origin,
    },
    body: JSON.stringify({ quoteId: id }),
  });
  expect(named.status).toBe(200);
  expect(
    await harness.raw("select origin,reviewer_id from explanation_attempt"),
  ).toEqual([{ origin: "reviewer", reviewer_id: Number(REVIEWER) }]);
});

async function makeAttemptAutomatic() {
  await harness.raw(
    `update explanation_attempt set origin='automatic', reviewer_id=null,
      inputs=(inputs::jsonb - 'grantId' - 'credential')::text`,
  );
}

it("offers a manual explanation after merge while an automatic job waits", async () => {
  const { get, path } = await openAutomatic(PrStates.MERGED);
  await harness.raw("update pull_request set state='merged', closed_at=now()");
  const view = await (await get()).json();
  expect(view).toMatchObject({ canRequest: true });
  expect(view).not.toHaveProperty("attempt");
  expect((await get(path)).status).toBe(200);
});

async function openAutomatic(state: PrState = PrStates.OPEN) {
  const opened = await openVerified({ state });
  await enableExplanation(harness.handle, { mode: ExplanationModes.AUTOMATIC });
  const id = await seedAttempt(harness.handle, opened.target, opened.grantId);
  await makeAttemptAutomatic();
  return { ...opened, id, path: `/requests/${id}` };
}

it("shows a waiting automatic attempt to a reader", async () => {
  const { get, id, path } = await openAutomatic();
  expect(await (await get()).json()).toMatchObject({
    attempt: { id, state: "waiting" },
  });
  expect((await get(path)).status).toBe(200);

  await enableExplanation(harness.handle, {
    mode: ExplanationModes.AUTOMATIC,
    allRepositories: false,
    repositories: [String(REPO_ID + 1)],
  });
  expect((await get(path)).status).toBe(404);
});

it("hides an automatic attempt from a reviewer without access", async () => {
  const { app, fake, get, path } = await openAutomatic();
  fake.failOn("fetchRepositoryById", FakeFailures.NOT_FOUND);
  expect((await get(path)).status).toBe(404);
  expect((await get()).status).toBe(404);
  expect((await app.request(ROOT + path + SPAN)).status).toBe(401);
});

it("hides an automatic attempt once the session is revoked", async () => {
  const { get, path } = await openAutomatic();
  await harness.raw("delete from auth_session");
  expect((await get(path)).status).toBe(401);
});

it("refuses a stale submit and submits nothing after a push", async () => {
  const services = stubServices();
  const { post } = await openExplanation(services);
  await enableExplanation(harness.handle);
  services.submit.mockResolvedValue({ ok: false, error: "stale" });
  const stale = await post({ quoteId });
  expect(stale.status).toBe(409);
  expect(await stale.json()).toMatchObject({ code: "pr-changed-since-read" });
  await pushRevision(harness.handle);
  const pushed = await post({ quoteId });
  expect(pushed.status).toBe(409);
  expect(await pushed.json()).toMatchObject({ code: "pr-changed-since-read" });
  expect(services.submit).toHaveBeenCalledTimes(1);
});

it("rejects duplicate revision selectors and blank refs", async () => {
  const { get } = await openExplanation();
  const duplicate = await get("", SPAN + "&head=other");
  expect(duplicate.status).toBe(400);
  const blank = await get("", "?base=%20&head=other");
  expect(blank.status).toBe(400);
});

it("keeps a replaced Brief on the same span historical", async () => {
  const { putSavedItem, get, target } = await openExplanation();
  await enableExplanation(harness.handle);
  const id = await seedResult(harness, target);
  await seedRevision(
    harness.handle,
    '{"pr":{"title":"Retry","description":"When online"}}',
  );
  const item = await putSavedItem(`${id}:1`);
  expect(item.status).toBe(404);
  const response = await get();
  expect(await response.json()).toEqual({
    state: "historical",
    enabled: true,
    canRequest: false,
    outdatedResult: expect.objectContaining({ id, current: false }),
  });
  const history = await get("/history");
  expect(await history.json()).toMatchObject({
    results: [{ id, current: false }],
  });
});

it.each([
  ["the repository leaves the list", { repositories: [] }, {}],
  [
    "the mode turns off",
    { mode: ExplanationModes.OFF },
    { offForInstance: true },
  ],
])("shows and accepts nothing once %s", async (_name, change, reach) => {
  const services = stubServices();
  const { putSavedItem, get, post, target } = await openExplanation(services);
  await enableExplanation(harness.handle);
  const id = await seedResult(harness, target);
  const evidence = `/${id}/evidence`;
  expect((await get(evidence)).status).toBe(200);
  await enableExplanation(harness.handle, change);
  const item = await putSavedItem(`${id}:1`);
  expect(item.status).toBe(404);
  const show = await get();
  expect(await show.json()).toEqual({
    state: "disabled",
    enabled: false,
    canRequest: false,
    ...reach,
  });
  const history = await get("/history");
  expect(await history.json()).toEqual({ results: [] });
  expect((await get(evidence)).status).toBe(404);
  expect((await post({ quoteId })).status).toBe(403);
  expect(services.submit).not.toHaveBeenCalled();
});

it("never substitutes a result or attempt from a different Brief", async () => {
  const { putSavedItem, get, target, grantId } = await openExplanation();
  await enableExplanation(harness.handle);
  const id = await seedResult(harness, target);
  const attempt = await seedAttempt(harness.handle, target, grantId);
  await seedBrief(harness.handle, 2);
  const other = "?base=base&head=head-2";
  const item = await putSavedItem(`${id}:1`, {}, other);
  expect(item.status).toBe(404);
  const history = await get("/history", other);
  expect(await history.json()).toEqual({ results: [] });
  expect((await get(`/${id}/evidence`, other)).status).toBe(404);
  expect((await get(`/requests/${attempt}`, other)).status).toBe(404);
});

it("requires a signed-in reviewer even with a known result ID", async () => {
  const { app, target } = await openExplanation();
  await enableExplanation(harness.handle);
  const id = await seedResult(harness, target);
  const response = await app.request(`${ROOT}/${id}/evidence${SPAN}`);
  expect(response.status).toBe(401);
  expect(response.headers.get("cache-control")).toBe("no-store");
});

it("records the selected outcome's exact passage references and gaps", async () => {
  const { putSavedItem, app, headers, target } = await openExplanation();
  await enableExplanation(harness.handle);
  const previous = {
    ...outcome.first,
    path: "old:worker.ts",
    ref: baseSha,
    side: "old" as const,
    startId: 2,
    endId: 3,
    endLine: 5,
    lines: ["before();", "stop();"],
  };
  const selected = {
    ...outcome,
    id: "2",
    related: [previous],
    gaps: ["invalid-related"],
  };
  const id = await seedResult(harness, target, false, [outcome, selected]);
  const response = await putSavedItem(`${id}:2`, { wording: "Check retry" });
  expect(response.status).toBe(200);
  expect(response.headers.get("cache-control")).toBe("no-store");
  const original = {
    revision: { baseSha, headSha, headIndex: 1 },
    target: { kind: "outcome", id: `${id}:2` },
    evidence: [
      `passage:["${headSha}","worker.ts","new",0,7,7,4,4]`,
      `passage:["${baseSha}","old:worker.ts","old",0,2,3,4,5]`,
    ],
    assumptions: ["invalid-related"],
  };
  const saved = (await response.json()) as SetSavedItemResponse;
  expect(saved).toMatchObject({
    item: {
      id: SAVED_ITEM_ID,
      wording: "Check retry",
      status: "original",
      version: 1,
      original,
      lastVerified: original,
    },
  });
  const list = await app.request(SAVED_ITEMS + SPAN, { headers });
  expect(await list.json()).toEqual({ items: [saved.item] });
  expect(JSON.stringify(saved)).not.toMatch(
    /retry\(\)|before\(\)|stop\(\)|It retries/,
  );
});

it("keeps a saved item but no generated text when a repo is unlisted", async () => {
  const { putSavedItem, app, headers, target } = await openExplanation();
  await enableExplanation(harness.handle);
  const id = await seedResult(harness, target);
  expect((await putSavedItem(`${id}:1`)).status).toBe(200);
  await enableExplanation(harness.handle, { repositories: [] });
  const response = await app.request(SAVED_ITEMS + SPAN, { headers });
  const result = await response.json();
  expect(result).toMatchObject({
    items: [{ original: { target: { id: `${id}:1` } } }],
  });
  expect(JSON.stringify(result)).not.toContain(outcome.title);
  expect(JSON.stringify(result)).not.toContain(outcome.explanation);
});

it("prevents duplicate items for one outcome across two tabs", async () => {
  const { putSavedItem, target, headers } = await openExplanation();
  await enableExplanation(harness.handle);
  const id = await seedResult(harness, target);
  const key = `${id}:1`;
  const other = "a719a9ad-e11d-4c7f-856b-dcec008bb002";
  const responses = await Promise.all([
    putSavedItem(key),
    putSavedItem(key, {}, SPAN, headers, other),
  ]);
  expect(
    responses.map((response) => response.status).toSorted((a, b) => a - b),
  ).toEqual([200, 409]);
});

it("refuses a related passage pinned to the wrong revision", async () => {
  const { putSavedItem, target } = await openExplanation();
  await enableExplanation(harness.handle);
  const related = [{ ...outcome.first, side: "old" as const }];
  const id = await seedResult(harness, target, false, [
    { ...outcome, related },
  ]);
  const response = await putSavedItem(`${id}:1`);
  expect(response.status).toBe(409);
});

it("refuses ambiguous selectors and forged placement or attribution", async () => {
  const { putSavedItem, target } = await openExplanation();
  await enableExplanation(harness.handle);
  const id = await seedResult(harness, target);
  for (const invalid of [
    "0:1",
    "1:0",
    "01:1",
    "1:02",
    "1:1:1",
    "1",
    "2:-1",
    "9223372036854775808:1",
  ]) {
    expect((await putSavedItem(invalid)).status).toBe(400);
  }
  const key = `${id}:1`;
  for (const claim of [
    { original: { evidence: ["made up"] } },
    { target: { kind: "outcome", id: key, assumptions: [] } },
    { authorizedResultId: id },
    { attribution: { recorder: "someone" } },
    { expectedVersion: 1 },
  ]) {
    expect((await putSavedItem(key, claim)).status).toBe(400);
  }
  const duplicate = await putSavedItem(key, {}, SPAN + "&head=other");
  expect(duplicate.status).toBe(400);
});

it("refuses missing, ambiguous and superseded outcomes", async () => {
  const { putSavedItem, app, headers, target } = await openExplanation();
  await enableExplanation(harness.handle);
  expect((await putSavedItem("1:1")).status).toBe(404);
  const id = await seedResult(harness, target);
  expect((await putSavedItem(`${id}:2`)).status).toBe(409);
  const next = await seedResult(harness, target, false, [outcome, outcome]);
  expect((await putSavedItem(`${id}:1`)).status).toBe(404);
  expect((await putSavedItem(`${next}:1`)).status).toBe(409);
  const list = await app.request(SAVED_ITEMS + SPAN, { headers });
  expect(await list.json()).toEqual({ items: [] });
});

it("refuses a withheld result without falling back to an older one", async () => {
  const { putSavedItem, target, provider } = await openExplanation();
  await enableExplanation(harness.handle);
  const old = await seedResult(harness, target);
  const token = await seedApiToken(
    harness.handle,
    provider,
    AccessLevels.PRIVATE_WRITE,
  );
  const auth = { authorization: `Bearer ${token}` };
  const allowed = await putSavedItem(`${old}:1`, {}, SPAN, auth, randomUUID());
  expect(allowed.status).toBe(200);
  expect(await allowed.json()).not.toHaveProperty(
    "item.attribution.decisionMaker",
  );
  const id = await seedResult(harness, target, true);
  const denied = await putSavedItem(`${id}:1`, {}, SPAN, auth);
  expect(denied.status).toBe(404);
  expect(denied.headers.get("cache-control")).toBe("no-store");
  const fallback = await putSavedItem(`${old}:1`, {}, SPAN, auth);
  expect(fallback.status).toBe(409);
});

it("keeps an outcome provisional when a group reuses the target ID", async () => {
  const { putSavedItem, app, headers, target } = await openExplanation();
  await enableExplanation(harness.handle);
  const id = await seedResult(harness, target);
  const key = `${id}:1`;
  const created = await putSavedItem(key);
  expect(created.status).toBe(200);
  const body = JSON.stringify({
    changeGroups: [{ id: key }],
    chunks: [{ id: "retry", file: "worker.ts", changeGroupId: key }],
  });
  await seedBrief(harness.handle, 2, body, ["retry"]);
  const list = await app.request(SAVED_ITEMS + "?base=base&head=head-2", {
    headers,
  });
  expect(await list.json()).toMatchObject({
    items: [
      {
        status: "provisional",
        lastVerified: {
          revision: { baseSha, headSha, headIndex: 1 },
          target: { kind: "outcome", id: key },
        },
      },
    ],
  });
});
