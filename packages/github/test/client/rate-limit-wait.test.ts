// How long a binding sits out GitHub's rate limits, over the real clients with
// their throttling on: the wait lives in that plugin, so a client without it
// answers at once whatever the binding asked for.
import { HttpStatuses } from "types/http";
import { describe, expect, it, vi } from "vitest";
import { createUserOctokit } from "../../src/auth/oauth";
import { bindOperatorGitHub } from "../../src/client/operator";
import { bindReviewerGitHub } from "../../src/client/reviewer";
import type { ReviewerRepoClient } from "../../src/client/types";
import { GitHubApiErrorCodes } from "../../src/errors";
import {
  NOT_FOUND,
  REPO,
  answerByToken,
  makeLogger,
  makeRepositoryBody,
  requireOperatorToken,
  requireRepoId,
  stubCredential,
  stubGitHubFetch,
  type RouteHandler,
  type StubResponse,
} from "./helpers";

const REPO_ID = requireRepoId(4242n);
const REPO_NAME = "acme/widgets";
const CAP_SECONDS = 5;
const PATIENCE = { maxRetryAfterSeconds: 5 };
const MINUTES_TO_RESET = 40;
/** Long enough for a call that answers at once, far short of any reset. */
const STILL_WAITING_MS = 400;

const LIMITED = { code: GitHubApiErrorCodes.RATE_LIMITED };
/** GitHub answers either for a limit, primary and secondary alike. */
const LIMIT_STATUSES = [HttpStatuses.FORBIDDEN, HttpStatuses.TOO_MANY_REQUESTS];

type LimitStatus = (typeof LIMIT_STATUSES)[number];

function makeSpentLimit(status: LimitStatus): StubResponse {
  const resetAt = Math.floor(Date.now() / 1000) + MINUTES_TO_RESET * 60;
  return {
    status,
    body: { message: "API rate limit exceeded" },
    headers: {
      "x-ratelimit-remaining": "0",
      "x-ratelimit-reset": String(resetAt),
    },
  };
}

function makeSecondaryLimit(
  status: LimitStatus,
  retryAfterSeconds: number,
): StubResponse {
  return {
    status,
    body: { message: "You have exceeded a secondary rate limit" },
    headers: { "retry-after": String(retryAfterSeconds) },
  };
}

/** One second of limit, then `answer`. */
function limitFirst(status: LimitStatus, answer: StubResponse): RouteHandler {
  let asked = 0;
  return () => {
    asked += 1;
    return asked === 1 ? makeSecondaryLimit(status, 1) : answer;
  };
}

let tokenCount = 0;

/** The throttle keeps its queues per token, so each case brings its own. */
function makeToken(): string {
  tokenCount += 1;
  return `ghu_limit_${tokenCount}`;
}

function bindThrottled(
  route: RouteHandler,
  options: { readonly maxRetryAfterSeconds?: number },
) {
  const stub = stubGitHubFetch(route);
  const onRateLimit = vi.fn();
  const token = makeToken();
  const operator = makeToken();
  const bindings = {
    ...options,
    log: makeLogger(),
    octokitFactory: (...[given, clientOptions]: OctokitFactoryInput) =>
      createUserOctokit(given, { ...clientOptions, fetch: stub.fetch }),
  };
  return { stub, onRateLimit, operator, token, bindings };
}

type OctokitFactoryInput = Parameters<typeof createUserOctokit>;

async function readWithin<Value>(call: Promise<Value>) {
  const waited = new Promise<"still waiting">((resolve) => {
    setTimeout(() => resolve("still waiting"), STILL_WAITING_MS);
  });
  return Promise.race([call, waited]);
}

describe.each(LIMIT_STATUSES)("a spent hourly limit answered %i", (status) => {
  it("fails a capped reviewer's read and write at once, asking once each", async () => {
    const { stub, token, bindings } = bindThrottled(
      () => makeSpentLimit(status),
      {
        maxRetryAfterSeconds: CAP_SECONDS,
      },
    );
    const github = bindReviewerGitHub(
      stubCredential(token, undefined),
      bindings,
    );

    const read = await readWithin(github.fetchRepositoryById(REPO_ID));
    const write = await readWithin(
      github
        .forRepo(REPO)
        .deletePendingPullRequestReview({ prNumber: 7, reviewId: 901n }),
    );

    expect(read).toMatchObject({ ok: false, error: LIMITED });
    expect(write).toMatchObject({ ok: false, error: LIMITED });
    expect(stub.requests).toHaveLength(2);
  });

  it("fails a capped quick read at once and says not to ask again", async () => {
    const { stub, token, bindings, onRateLimit } = bindThrottled(
      () => makeSpentLimit(status),
      { maxRetryAfterSeconds: CAP_SECONDS },
    );
    const github = bindReviewerGitHub(stubCredential(token, undefined), {
      ...bindings,
      quickReads: { onRateLimit },
    });

    const read = await readWithin(github.fetchRepositoryById(REPO_ID));

    expect(read).toMatchObject({ ok: false, error: LIMITED });
    expect(onRateLimit).toHaveBeenCalledTimes(1);
    expect(stub.requests).toHaveLength(1);
  });

  it("fails a capped operator's reads at once, on either binding", async () => {
    const token = makeToken();
    const operator = makeToken();
    const { bindings } = bindThrottled(
      answerByToken({ [token]: NOT_FOUND, [operator]: makeSpentLimit(status) }),
      { maxRetryAfterSeconds: CAP_SECONDS },
    );
    const operatorToken = requireOperatorToken(operator);
    const reviewer = bindReviewerGitHub(stubCredential(token, undefined), {
      ...bindings,
      operatorReads: {
        token: operatorToken,
        repo: REPO,
        prNumber: 7,
        loadKnownCommits: async () => new Set(),
      },
    });

    const fallback = await readWithin(
      reviewer.forRepo(REPO).fetchPullRequest(7),
    );
    const own = await readWithin(
      bindOperatorGitHub(operatorToken, bindings).fetchRepositoryById(REPO_ID),
    );

    expect(fallback).toMatchObject({ ok: false, error: LIMITED });
    expect(own).toMatchObject({ ok: false, error: LIMITED });
  });

  it("holds a binding with no cap until the reset, as a job expects", async () => {
    const { stub, token, operator, bindings } = bindThrottled(
      () => makeSpentLimit(status),
      {},
    );
    const reviewer = bindReviewerGitHub(
      stubCredential(token, undefined),
      bindings,
    );
    const operatorReads = bindOperatorGitHub(
      requireOperatorToken(operator),
      bindings,
    );

    const reads = await Promise.all([
      readWithin(reviewer.fetchRepositoryById(REPO_ID)),
      readWithin(operatorReads.fetchRepositoryById(REPO_ID)),
    ]);

    expect(reads).toEqual(["still waiting", "still waiting"]);
    expect(stub.requests).toHaveLength(2);
  });
});

describe.each(LIMIT_STATUSES)("a short limit answered %i", (status) => {
  it("is still sat out under the cap", async () => {
    const { stub, token, bindings } = bindThrottled(
      limitFirst(status, { status: 200, body: makeRepositoryBody(REPO_NAME) }),
      { maxRetryAfterSeconds: CAP_SECONDS },
    );
    const github = bindReviewerGitHub(
      stubCredential(token, undefined),
      bindings,
    );

    const read = await github.fetchRepositoryById(REPO_ID);

    expect(read.ok).toBe(true);
    expect(stub.requests).toHaveLength(2);
  });

  const EMPTY_COMMENTS = {
    data: {
      node: {
        comments: {
          pageInfo: { hasNextPage: false, endCursor: null },
          nodes: [],
        },
      },
    },
  };

  it.each<[string, unknown, (repo: ReviewerRepoClient) => Promise<unknown>]>([
    [
      "deletes a pending review",
      {},
      (repo) =>
        repo.deletePendingPullRequestReview(
          { prNumber: 7, reviewId: 901n },
          PATIENCE,
        ),
    ],
    [
      "lists the author's reviews",
      [],
      (repo) =>
        repo.listReviewsByAuthor({ prNumber: 7, authorId: 42n }, PATIENCE),
    ],
    [
      "lists a pending review's comments",
      EMPTY_COMMENTS,
      (repo) => repo.listPendingReviewComments("PRR_1", PATIENCE),
    ],
  ])("%s on the call's own patience", async (_name, body, ask) => {
    const { stub, token, bindings } = bindThrottled(
      limitFirst(status, { status: 200, body }),
      { maxRetryAfterSeconds: 0 },
    );
    const github = bindReviewerGitHub(
      stubCredential(token, undefined),
      bindings,
    );

    const answer = await ask(github.forRepo(REPO));

    expect(answer).toMatchObject({ ok: true });
    expect(stub.requests).toHaveLength(2);
  });
});
