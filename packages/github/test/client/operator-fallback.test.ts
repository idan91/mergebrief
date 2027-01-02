import { describe, expect, it, vi } from "vitest";
import { bindReviewerGitHub } from "../../src/client/reviewer";
import { GitHubApiErrorCodes } from "../../src/errors";
import {
  NOT_FOUND,
  OLD_TOKEN,
  OPERATOR_TOKEN,
  PULL,
  REPO,
  UNAUTHORIZED,
  answerByToken,
  formatTokenAuthorization,
  makeLogger,
  makeOctokitFactory,
  requireOperatorToken,
  requireRepoId,
  stubCredential,
  stubGitHubFetch,
  type GitHubFetchStub,
  type StubResponse,
} from "./helpers";

const BASE_SHA = "a".repeat(40);
const HEAD_SHA = "b".repeat(40);
const SHORT_SHA = HEAD_SHA.slice(0, 7);
const UNKNOWN_SHA = "c".repeat(40);
const DIFF = { status: 200, body: "diff --git a/src/a.ts b/src/a.ts\n" };

async function loadPassedCommits(): Promise<ReadonlySet<string>> {
  return new Set([BASE_SHA, HEAD_SHA]);
}

function bindWithOperator(
  stub: GitHubFetchStub,
  loadKnownCommits = loadPassedCommits,
  onRefused = vi.fn(),
) {
  const log = makeLogger();
  const github = bindReviewerGitHub(stubCredential(OLD_TOKEN, undefined), {
    log,
    octokitFactory: makeOctokitFactory(stub),
    operatorReads: {
      token: requireOperatorToken(OPERATOR_TOKEN),
      repo: REPO,
      prNumber: 7,
      loadKnownCommits,
      onRefused,
    },
  });
  return { github, log };
}

function stubDeniedReviewer(
  operatorAnswer: StubResponse,
  reviewerDenial: StubResponse = NOT_FOUND,
): GitHubFetchStub {
  return stubGitHubFetch(
    answerByToken({
      [OLD_TOKEN]: reviewerDenial,
      [OPERATOR_TOKEN]: operatorAnswer,
    }),
  );
}

function listAuthorizations(stub: GitHubFetchStub): (string | undefined)[] {
  return stub.requests.map((request) => request.authorization);
}

const REVIEWER_ONLY = [formatTokenAuthorization(OLD_TOKEN)];

describe("bindReviewerGitHub operator reads", () => {
  it("asks for the token's check when the operator token gets a 401", async () => {
    const onRefused = vi.fn();
    const { github, log } = bindWithOperator(
      stubDeniedReviewer(UNAUTHORIZED),
      loadPassedCommits,
      onRefused,
    );

    await github.forRepo(REPO).fetchPullRequest(7);

    expect(onRefused).toHaveBeenCalledTimes(1);
    expect(log.warn).toHaveBeenCalledTimes(1);
  });

  it("asks for no check when the operator token answers", async () => {
    const onRefused = vi.fn();
    const { github } = bindWithOperator(
      stubDeniedReviewer(PULL),
      loadPassedCommits,
      onRefused,
    );

    await github.forRepo(REPO).fetchPullRequest(7);

    expect(onRefused).not.toHaveBeenCalled();
  });

  it("keeps a failure that is not a denial off the operator token", async () => {
    const stub = stubDeniedReviewer(PULL, {
      status: 422,
      body: { message: "unprocessable" },
    });
    const { github } = bindWithOperator(stub);

    const result = await github.forRepo(REPO).fetchPullRequest(7);

    expect(result.ok).toBe(false);
    expect(listAuthorizations(stub)).not.toContain(
      formatTokenAuthorization(OPERATOR_TOKEN),
    );
  });

  it("matches the operator repository ignoring case", async () => {
    const stub = stubDeniedReviewer(PULL);
    const { github } = bindWithOperator(stub);

    const result = await github
      .forRepo({ owner: "Acme", repo: "Widgets" })
      .fetchPullRequest(7);

    expect(result.ok).toBe(true);
  });

  it("keeps account reads on the reviewer's token", async () => {
    const stub = stubDeniedReviewer(PULL);
    const { github } = bindWithOperator(stub);

    const result = await github.fetchRepositoryById(requireRepoId(4242n));

    expect(result.ok || result.error.code).toBe(GitHubApiErrorCodes.NOT_FOUND);
    expect(listAuthorizations(stub)).toEqual(REVIEWER_ONLY);
  });
});

describe("bindReviewerGitHub operator reach", () => {
  it("refuses a compare whose head is an unknown commit", async () => {
    const stub = stubDeniedReviewer(DIFF);
    const { github } = bindWithOperator(stub);

    const result = await github
      .forRepo(REPO)
      .fetchCheckedCompareDiff({ base: BASE_SHA, head: UNKNOWN_SHA });

    expect(result.ok || result.error.code).toBe(GitHubApiErrorCodes.NOT_FOUND);
    expect(listAuthorizations(stub)).toEqual(REVIEWER_ONLY);
  });

  it("refuses a compare at a short sha, even a known one", async () => {
    const stub = stubDeniedReviewer(DIFF);
    const { github } = bindWithOperator(
      stub,
      async () => new Set([BASE_SHA, SHORT_SHA]),
    );

    const result = await github
      .forRepo(REPO)
      .fetchCheckedCompareDiff({ base: BASE_SHA, head: SHORT_SHA });

    expect(result.ok || result.error.code).toBe(GitHubApiErrorCodes.NOT_FOUND);
    expect(listAuthorizations(stub)).toEqual(REVIEWER_ONLY);
  });

  it("loads the known commits only for a denied read at commits", async () => {
    const stub = stubDeniedReviewer(PULL);
    const loadKnownCommits = vi.fn(loadPassedCommits);
    const { github } = bindWithOperator(stub, loadKnownCommits);

    await github.forRepo(REPO).fetchPullRequest(7);
    expect(loadKnownCommits).not.toHaveBeenCalled();

    await github
      .forRepo(REPO)
      .fetchCheckedCompareDiff({ base: BASE_SHA, head: HEAD_SHA });
    expect(loadKnownCommits).toHaveBeenCalledTimes(1);
  });
});
