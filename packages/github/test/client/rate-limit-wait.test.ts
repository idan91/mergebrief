// How long a binding sits out GitHub's rate limits, over the real clients with
// their throttling on: the wait lives in that plugin, so a client without it
// answers at once whatever the binding asked for.
import { describe, expect, it, vi } from "vitest";
import { createUserOctokit } from "../../src/auth/oauth";
import { bindOperatorGitHub } from "../../src/client/operator";
import { bindReviewerGitHub } from "../../src/client/reviewer";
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
const CAP_SECONDS = 5;
const MINUTES_TO_RESET = 40;
/** Long enough for a call that answers at once, far short of any reset. */
const STILL_WAITING_MS = 400;

const LIMITED = { code: GitHubApiErrorCodes.RATE_LIMITED, status: 403 };

function makeSpentLimit(): StubResponse {
  const resetAt = Math.floor(Date.now() / 1000) + MINUTES_TO_RESET * 60;
  return {
    status: 403,
    body: { message: "API rate limit exceeded" },
    headers: {
      "x-ratelimit-remaining": "0",
      "x-ratelimit-reset": String(resetAt),
    },
  };
}

function makeSecondaryLimit(retryAfterSeconds: number): StubResponse {
  return {
    status: 403,
    body: { message: "You have exceeded a secondary rate limit" },
    headers: { "retry-after": String(retryAfterSeconds) },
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
  token = makeToken(),
) {
  const stub = stubGitHubFetch(route);
  const onRateLimit = vi.fn();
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

describe("a spent hourly limit", () => {
  it("fails a capped reviewer's read and write at once, asking once each", async () => {
    const { stub, token, bindings } = bindThrottled(makeSpentLimit, {
      maxRetryAfterSeconds: CAP_SECONDS,
    });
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
      makeSpentLimit,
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
      answerByToken({ [token]: NOT_FOUND, [operator]: makeSpentLimit() }),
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
      makeSpentLimit,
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

describe("a short limit", () => {
  it("is still sat out under the cap", async () => {
    let asked = 0;
    const { stub, token, bindings } = bindThrottled(
      () => {
        asked += 1;
        return asked === 1
          ? makeSecondaryLimit(1)
          : { status: 200, body: makeRepositoryBody("acme/widgets") };
      },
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
});
