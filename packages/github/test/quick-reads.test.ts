// How long a read lasts for a caller that asks again itself: the calls it
// makes, the waits between them, and the silence it puts up with. Exercised
// through the real clients over a stubbed fetch, with the clock faked.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createUserOctokit } from "../src/auth/oauth";
import { READ_SILENCE_TIMEOUT_MS } from "../src/auth/quick-reads";
import { bindReviewerGitHub } from "../src/client/reviewer";
import {
  OLD_TOKEN,
  REPO,
  makeLogger,
  makeOctokitFactory,
  makeRepositoryBody,
  requireRepoId,
  stubCredential,
  stubGitHubFetch,
  type GitHubFetchStub,
} from "./client/helpers";

const REPO_ID = requireRepoId(4242n);
const BAD_GATEWAY = { status: 502, body: { message: "Server Error" } };
const REPOSITORY = { status: 200, body: makeRepositoryBody("acme/widgets") };
const READ_CALLS = 4;
/** Every fast wait and a margin, still short of octokit's first two waits. */
const FAST_WAITS_MS = 2_600;
/** octokit's own waits: 1 s, 4 s, then 9 s. */
const PATIENT_WAITS_MS = 14_500;
/** Past the deadline by what the client spends on zero-length timers. */
const SILENCE_MS = READ_SILENCE_TIMEOUT_MS + 100;
const LONG_AFTER_MS = 120_000;
const CHUNK_GAP_MS = 9_000;
const QUERY = "query Viewer { viewer { login } }";
const MUTATION = "mutation Ready { ready { id } }";

/** Whether a call settled, without waiting for it. */
function trackSettled(call: Promise<unknown>): { settled: boolean } {
  const track = { settled: false };
  const markSettled = () => {
    track.settled = true;
  };
  call.then(markSettled, markSettled);
  return track;
}

const onRateLimit = vi.fn<() => void>();

function bindReviewer(stub: GitHubFetchStub, isQuick: boolean) {
  return bindReviewerGitHub(stubCredential(OLD_TOKEN, undefined), {
    log: makeLogger(),
    quickReads: isQuick ? { onRateLimit } : undefined,
    octokitFactory: makeOctokitFactory(stub),
  });
}

function makeQuickOctokit(fetchImpl: typeof fetch) {
  return createUserOctokit(OLD_TOKEN, {
    throttle: false,
    quickReads: { onRateLimit },
    fetch: fetchImpl,
  });
}

/** Sends `chunks` one gap apart, then ends, or goes silent when told to. */
function streamJson(
  chunks: readonly string[],
  goesSilent: boolean,
  signal: AbortSignal | null | undefined,
): Response {
  const encoder = new TextEncoder();
  const body = new ReadableStream({
    async start(controller) {
      signal?.addEventListener("abort", () => controller.error(signal.reason));
      for (const chunk of chunks) {
        await new Promise((resolve) => {
          setTimeout(resolve, CHUNK_GAP_MS);
        });
        controller.enqueue(encoder.encode(chunk));
      }
      if (!goesSilent) {
        controller.close();
      }
    },
  });
  return new Response(body, {
    headers: { "content-type": "application/json" },
  });
}

beforeEach(() => {
  onRateLimit.mockReset();
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("a quick read", () => {
  it("asks four times within seconds while GitHub answers a 5xx", async () => {
    const stub = stubGitHubFetch(() => BAD_GATEWAY);

    const read = bindReviewer(stub, true).fetchRepositoryById(REPO_ID);
    await vi.advanceTimersByTimeAsync(FAST_WAITS_MS);

    expect(await read).toMatchObject({
      ok: false,
      error: { code: "request-failed", status: 502 },
    });
    expect(stub.requests).toHaveLength(READ_CALLS);
  });

  it("answers from the last retry", async () => {
    let asked = 0;
    const stub = stubGitHubFetch(() => {
      asked += 1;
      return asked < READ_CALLS ? BAD_GATEWAY : REPOSITORY;
    });

    const read = bindReviewer(stub, true).fetchRepositoryById(REPO_ID);
    await vi.advanceTimersByTimeAsync(FAST_WAITS_MS);

    expect((await read).ok).toBe(true);
  });

  it.each([401, 403, 404, 406, 422])(
    "asks once when GitHub answers a %i",
    async (status) => {
      const stub = stubGitHubFetch(() => ({ status, body: { message: "no" } }));

      const read = bindReviewer(stub, true).fetchRepositoryById(REPO_ID);
      await vi.advanceTimersByTimeAsync(FAST_WAITS_MS);

      expect((await read).ok).toBe(false);
      expect(stub.requests).toHaveLength(1);
      expect(onRateLimit).not.toHaveBeenCalled();
    },
  );

  it("reports a secondary rate limit, asking once", async () => {
    const stub = stubGitHubFetch(() => ({
      status: 403,
      body: { message: "You have exceeded a secondary rate limit" },
    }));

    const read = bindReviewer(stub, true).fetchRepositoryById(REPO_ID);
    await vi.advanceTimersByTimeAsync(FAST_WAITS_MS);

    expect((await read).ok).toBe(false);
    expect(stub.requests).toHaveLength(1);
    expect(onRateLimit).toHaveBeenCalledTimes(1);
  });

  it("falls back to octokit's own patience on a 429", async () => {
    const stub = stubGitHubFetch(() => ({
      status: 429,
      body: { message: "slow down" },
    }));

    const read = bindReviewer(stub, true).fetchRepositoryById(REPO_ID);
    const track = trackSettled(read);
    await vi.advanceTimersByTimeAsync(FAST_WAITS_MS);
    expect(track.settled).toBe(false);
    await vi.advanceTimersByTimeAsync(PATIENT_WAITS_MS);

    expect((await read).ok).toBe(false);
    expect(stub.requests).toHaveLength(1 + READ_CALLS);
    expect(onRateLimit).toHaveBeenCalledTimes(1);
  });

  it("gives up on a GitHub that never answers, asking once", async () => {
    const stub = stubGitHubFetch(() => undefined);

    const read = bindReviewer(stub, true).fetchRepositoryById(REPO_ID);
    await vi.advanceTimersByTimeAsync(SILENCE_MS);

    expect(await read).toMatchObject({
      ok: false,
      error: { code: "request-failed" },
    });
    expect(stub.requests).toHaveLength(1);
  });

  it("fails a body that stops half way instead of reading it empty", async () => {
    const fetchImpl = vi.fn(
      async (_input: Parameters<typeof fetch>[0], init?: RequestInit) =>
        streamJson(['{"full'], true, init?.signal),
    );
    const read = makeQuickOctokit(fetchImpl).request("GET /user");
    trackSettled(read);

    await vi.advanceTimersByTimeAsync(CHUNK_GAP_MS + SILENCE_MS);

    await expect(read).rejects.toMatchObject({ status: 500 });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it("keeps a slow body that is still arriving", async () => {
    const chunks = ['{"login"', ":", '"octocat"', "}"];
    const fetchImpl = vi.fn(
      async (_input: Parameters<typeof fetch>[0], init?: RequestInit) =>
        streamJson(chunks, false, init?.signal),
    );
    const read = makeQuickOctokit(fetchImpl).request("GET /user");

    await vi.advanceTimersByTimeAsync(
      CHUNK_GAP_MS * chunks.length + CHUNK_GAP_MS,
    );

    expect((await read).data).toEqual({ login: "octocat" });
  });

  it("treats a GraphQL query as a read", async () => {
    const stub = stubGitHubFetch(() => BAD_GATEWAY);
    const read = makeQuickOctokit(stub.fetch).graphql(`\n${QUERY}`);
    trackSettled(read);

    await vi.advanceTimersByTimeAsync(FAST_WAITS_MS);

    await expect(read).rejects.toMatchObject({ status: 502 });
    expect(stub.requests).toHaveLength(READ_CALLS);
  });
});

describe("what a quick binding leaves alone", () => {
  it.each([
    ["GraphQL mutation", () => MUTATION],
    ["GraphQL document of unknown kind", () => "{ viewer { login } }"],
  ])("puts no deadline on a %s", async (_kind, readDocument) => {
    const stub = stubGitHubFetch(() => undefined);

    const call = makeQuickOctokit(stub.fetch).graphql(readDocument());
    const track = trackSettled(call);
    await vi.advanceTimersByTimeAsync(LONG_AFTER_MS);

    expect(track.settled).toBe(false);
    expect(stub.requests).toHaveLength(1);
  });

  it("leaves a read that brings its own retry count alone", async () => {
    const stub = stubGitHubFetch(() => BAD_GATEWAY);

    const read = makeQuickOctokit(stub.fetch).request("GET /user", {
      request: { retries: 0 },
    });
    trackSettled(read);
    await vi.advanceTimersByTimeAsync(FAST_WAITS_MS);

    await expect(read).rejects.toMatchObject({ status: 502 });
    expect(stub.requests).toHaveLength(1);
  });

  it("leaves a read that brings its own deadline alone", async () => {
    const stub = stubGitHubFetch(() => undefined);
    const { signal } = new AbortController();

    const read = makeQuickOctokit(stub.fetch).request("GET /user", {
      request: { signal },
    });
    const track = trackSettled(read);
    await vi.advanceTimersByTimeAsync(LONG_AFTER_MS);

    expect(track.settled).toBe(false);
  });

  it("asks for a create once, with no deadline", async () => {
    const stub = stubGitHubFetch(() => undefined);
    const repo = bindReviewer(stub, true).forRepo(REPO);

    const call = repo.addPullRequestReviewThread({
      reviewNodeId: "PRR_1",
      path: "a.ts",
      body: "words",
      subjectType: "file",
    });
    const track = trackSettled(call);
    await vi.advanceTimersByTimeAsync(LONG_AFTER_MS);

    expect(track.settled).toBe(false);
    expect(stub.requests).toHaveLength(1);
  });

  it("leaves a caller that waits on octokit's patience", async () => {
    const stub = stubGitHubFetch(() => BAD_GATEWAY);

    const read = bindReviewer(stub, false).fetchRepositoryById(REPO_ID);
    const track = trackSettled(read);
    await vi.advanceTimersByTimeAsync(FAST_WAITS_MS);
    expect(track.settled).toBe(false);
    await vi.advanceTimersByTimeAsync(PATIENT_WAITS_MS);

    expect((await read).ok).toBe(false);
    expect(stub.requests).toHaveLength(READ_CALLS);
  });
});
