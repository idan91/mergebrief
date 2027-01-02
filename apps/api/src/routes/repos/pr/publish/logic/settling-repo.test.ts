// A submit that GitHub starts limiting part way: the calls that settle it sit
// the limit out, as far as the submit's own time allows.
import {
  GitHubApiErrorCodes,
  PullRequestReviewStates,
  RenewalFailureCodes,
  type GitHubCall,
  type RateLimitPatience,
  type ReviewerRepoClient,
} from "github";
import { FakeFailures, makeFakeGitHub, type FakeGitHub } from "github/testing";
import { ReviewOutcomes } from "types";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  PR_NUMBER,
  REPO_SLUG,
  makeDraftCommentRow,
} from "../../../../../../test/fixtures";
import { arrangeFakePullRequest } from "../../../../../../test/reviewer-github";
import { testLogger } from "../../../../../../test/logging";
import { publishReview } from "../index";

// The submit sleeps a limit out before it settles, which no fake timer reaches.
vi.mock("node:timers/promises", () => ({ setTimeout: async () => {} }));

/** octokit's own wait for a secondary limit that names none. */
const LIMIT_SECONDS = 60;
/** The write deadline of a claim taken this moment. */
const WRITE_WINDOW_MS = 150_000;
const [OWNER = "", REPO = ""] = REPO_SLUG.split("/");

const REFUSED = {
  ok: false,
  error: { kind: "github-denied", phase: "mutation" },
};
const UNCONFIRMED = { ok: false, error: { kind: "submit-unconfirmed" } };

let fake: FakeGitHub;

/** The viewer's client, whose settling calls meet a limit `LIMIT_SECONDS` long. */
function bindLimitedClient(patiences: number[]): ReviewerRepoClient {
  const client = fake
    .bindReviewerGitHub(
      {
        readToken: async () => ({ ok: true, value: "viewer-token" }),
        renewToken: async () => ({
          ok: false,
          error: { code: RenewalFailureCodes.REFUSED },
        }),
      },
      { log: testLogger() },
    )
    .forRepo({ owner: OWNER, repo: REPO });

  async function sitOut<Value>(
    call: () => GitHubCall<Value>,
    patience: RateLimitPatience | undefined,
  ): GitHubCall<Value> {
    const maxSeconds = patience?.maxRetryAfterSeconds ?? 0;
    patiences.push(maxSeconds);
    if (maxSeconds >= LIMIT_SECONDS) {
      return call();
    }
    const code = GitHubApiErrorCodes.RATE_LIMITED;
    return { ok: false, error: { code, message: "limited" } };
  }
  return {
    ...client,
    deletePendingPullRequestReview: (review, patience) =>
      sitOut(() => client.deletePendingPullRequestReview(review), patience),
    listReviewsByAuthor: (input, patience) =>
      sitOut(() => client.listReviewsByAuthor(input), patience),
    listPendingReviewComments: (nodeId, patience) =>
      sitOut(() => client.listPendingReviewComments(nodeId), patience),
  };
}

async function submitWithin(writeWindowMs: number) {
  const patiences: number[] = [];
  const repo = bindLimitedClient(patiences);
  const result = await publishReview(
    { repo, log: testLogger() },
    {
      pin: { prNumber: PR_NUMBER, commitId: "a".repeat(40) },
      reviewerId: 42n,
      recordPending: async () => true,
      recordDispatch: async () => true,
      outcome: ReviewOutcomes.COMMENT,
      body: "Submitted with MergeBrief",
      drafts: [makeDraftCommentRow()],
      writeDeadline: new Date(Date.now() + writeWindowMs),
    },
  );
  const ref = { owner: OWNER, repo: REPO, prNumber: PR_NUMBER };
  return {
    result,
    patiences,
    isReviewLeft: fake
      .readReviews(ref)
      .some((review) => review.state === PullRequestReviewStates.PENDING),
  };
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  fake = makeFakeGitHub();
  arrangeFakePullRequest(fake, { repoId: 424242 });
});

afterEach(() => {
  vi.useRealTimers();
});

describe("a submit GitHub starts limiting", () => {
  it("still deletes the half-sent review once the limit is over", async () => {
    fake.failOn("addPullRequestReviewThread", FakeFailures.RATE_LIMITED);

    const { result, isReviewLeft } = await submitWithin(WRITE_WINDOW_MS);

    expect(result).toMatchObject(REFUSED);
    expect(isReviewLeft).toBe(false);
  });

  it("still learns that a submit without an answer never landed", async () => {
    fake.failOn("submitPullRequestReview", FakeFailures.SERVER_ERROR);

    const { result, isReviewLeft } = await submitWithin(WRITE_WINDOW_MS);

    expect(result).toMatchObject(REFUSED);
    expect(isReviewLeft).toBe(false);
  });

  it("waits no longer than the submit's own time leaves", async () => {
    fake.failOn("addPullRequestReviewThread", FakeFailures.RATE_LIMITED);

    const { result, patiences } = await submitWithin(50_000);

    expect(result).toEqual(UNCONFIRMED);
    expect(patiences).toEqual([35, 35]);
  });

  it("keeps a request's usual patience once that time is spent", async () => {
    fake.failOn("addPullRequestReviewThread", FakeFailures.RATE_LIMITED);

    const { patiences } = await submitWithin(1_000);

    expect(patiences).toEqual([5, 5]);
  });
});
