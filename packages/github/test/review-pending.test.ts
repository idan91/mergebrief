// Pending-review lifecycle tests: finding the viewer's stale pending review
// off the paginated review list, and deleting one with a 404 folding to ok.
// REST is stubbed at the `octokit.rest.pulls` and `octokit.paginate` seams.
import { RequestError, type Octokit } from "octokit";
import { describe, expect, it, vi } from "vitest";
import { createUserOctokit } from "../src/auth/oauth";
import { GitHubApiErrorCodes } from "../src/errors";
import {
  listCommentsForReview,
  listPendingReviewComments,
  hasPullRequestReviewPublished,
  deletePendingPullRequestReview,
  findPendingPullRequestReview,
  listReviewsByAuthor,
} from "../src/operations/review-pending";
import {
  LEAKED_TOKEN,
  makeSecondaryLimitError,
} from "./fixtures/graphql-error";

function mockOctokit(overrides: {
  paginate?: ReturnType<typeof vi.fn>;
  deletePendingReview?: ReturnType<typeof vi.fn>;
  listCommentsForReview?: ReturnType<typeof vi.fn>;
  graphql?: ReturnType<typeof vi.fn>;
}): Octokit {
  const listReviews = vi.fn();
  const stub = {
    paginate: overrides.paginate ?? vi.fn(),
    graphql: overrides.graphql ?? vi.fn(),
    rest: {
      pulls: {
        listReviews,
        deletePendingReview: overrides.deletePendingReview ?? vi.fn(),
        listCommentsForReview: overrides.listCommentsForReview ?? vi.fn(),
      },
    },
  };
  return stub as unknown as Octokit;
}

const REF = { owner: "o", repo: "r", prNumber: 7 } as const;

function makeRequestError(status: number): RequestError {
  return new RequestError(`status ${status}`, status, {
    request: {
      method: "GET",
      url: "https://api.github.com",
      headers: { authorization: `token ${LEAKED_TOKEN}` },
    },
    response: { status, url: "https://api.github.com", headers: {}, data: {} },
  });
}

describe("findPendingPullRequestReview", () => {
  it("returns the pending review's ids, skipping submitted reviews", async () => {
    const paginate = vi.fn().mockResolvedValue([
      { id: 1, node_id: "PRR_one", state: "APPROVED" },
      { id: 2, node_id: "PRR_two", state: "PENDING" },
    ]);
    const octokit = mockOctokit({ paginate });
    const result = await findPendingPullRequestReview(octokit, REF);

    expect(result.ok).toBe(true);
    if (!result.ok) {
      throw new Error("unreachable");
    }
    expect(result.value).toEqual({ reviewId: 2n, reviewNodeId: "PRR_two" });
    const [, params] = paginate.mock.calls[0] ?? [];
    expect(params).toMatchObject({ owner: "o", repo: "r", pull_number: 7 });
  });

  it("returns undefined when no review is pending", async () => {
    const paginate = vi
      .fn()
      .mockResolvedValue([{ id: 1, node_id: "PRR_one", state: "COMMENTED" }]);
    const result = await findPendingPullRequestReview(
      mockOctokit({ paginate }),
      REF,
    );

    expect(result.ok).toBe(true);
    if (!result.ok) {
      throw new Error("unreachable");
    }
    expect(result.value).toBeUndefined();
  });

  it("rejects a pending review id past the safe-integer range", async () => {
    const paginate = vi
      .fn()
      .mockResolvedValue([
        { id: 9007199254740992, node_id: "PRR_big", state: "PENDING" },
      ]);
    const result = await findPendingPullRequestReview(
      mockOctokit({ paginate }),
      REF,
    );

    expect(result.ok).toBe(false);
    if (result.ok) {
      throw new Error("unreachable");
    }
    expect(result.error.code).toBe(GitHubApiErrorCodes.REQUEST_FAILED);
  });

  it("maps a list failure to a sanitized error", async () => {
    const paginate = vi.fn().mockRejectedValue(makeRequestError(403));
    const result = await findPendingPullRequestReview(
      mockOctokit({ paginate }),
      REF,
    );

    expect(result.ok).toBe(false);
    if (result.ok) {
      throw new Error("unreachable");
    }
    expect(result.error.code).toBe(GitHubApiErrorCodes.FORBIDDEN);
    expect(JSON.stringify(result.error)).not.toContain(LEAKED_TOKEN);
  });
});

describe("hasPullRequestReviewPublished", () => {
  it("is false while the review is pending or missing from the list", async () => {
    const pending = vi
      .fn()
      .mockResolvedValue([{ id: 12, node_id: "PRR_a", state: "PENDING" }]);
    const missing = vi
      .fn()
      .mockResolvedValue([{ id: 99, node_id: "PRR_z", state: "APPROVED" }]);

    expect(
      await hasPullRequestReviewPublished(mockOctokit({ paginate: pending }), {
        ...REF,
        reviewId: 12n,
      }),
    ).toEqual({ ok: true, value: false });
    expect(
      await hasPullRequestReviewPublished(mockOctokit({ paginate: missing }), {
        ...REF,
        reviewId: 12n,
      }),
    ).toEqual({ ok: true, value: false });
  });
});

describe("listReviewsByAuthor", () => {
  const INPUT = { ...REF, authorId: 42n };

  function makeReviewEntry(extra: Record<string, unknown> = {}) {
    return {
      id: 12,
      node_id: "PRR_a",
      state: "COMMENTED",
      body: "looks good",
      user: { id: 42 },
      submitted_at: "2026-10-06T10:00:00Z",
      ...extra,
    };
  }

  it("returns the reviewed commit for an exact recovery check", async () => {
    const paginate = vi
      .fn()
      .mockResolvedValue([makeReviewEntry({ commit_id: "reviewed-head" })]);
    const result = await listReviewsByAuthor(mockOctokit({ paginate }), INPUT);
    expect(result).toMatchObject({
      ok: true,
      value: [{ reviewId: 12n, commitId: "reviewed-head" }],
    });
  });

  it("ignores another user's review and one with no user", async () => {
    const paginate = vi
      .fn()
      .mockResolvedValue([
        makeReviewEntry({ user: { id: 7 } }),
        makeReviewEntry({ user: null }),
      ]);

    const result = await listReviewsByAuthor(mockOctokit({ paginate }), INPUT);

    expect(result).toEqual({ ok: true, value: [] });
  });

  it("keeps a pending review with its state and no submit time", async () => {
    const paginate = vi
      .fn()
      .mockResolvedValue([
        makeReviewEntry({ state: "PENDING", body: null, submitted_at: null }),
      ]);

    const result = await listReviewsByAuthor(mockOctokit({ paginate }), INPUT);

    expect(result).toEqual({
      ok: true,
      value: [{ reviewId: 12n, state: "PENDING", body: "" }],
    });
  });

  it("fails rather than skip an entry it cannot read", async () => {
    const paginate = vi
      .fn()
      .mockResolvedValue([
        makeReviewEntry(),
        makeReviewEntry({ user: { id: "x" } }),
      ]);

    const result = await listReviewsByAuthor(mockOctokit({ paginate }), INPUT);

    expect(result.ok).toBe(false);
  });
});

function makeCommentPage(bodies: readonly string[], endCursor: string | null) {
  const nodes = bodies.map((body) => ({ path: "src/a.ts", body }));
  const pageInfo = { hasNextPage: endCursor !== null, endCursor };
  return { node: { comments: { pageInfo, nodes } } };
}

describe("listPendingReviewComments", () => {
  it("reads every page of the review's comments", async () => {
    const graphql = vi
      .fn()
      .mockResolvedValueOnce(makeCommentPage(["one"], "next"))
      .mockResolvedValueOnce(makeCommentPage(["two"], null));
    const result = await listPendingReviewComments(
      mockOctokit({ graphql }),
      "PRR_kwDOpending",
    );

    expect(result).toEqual({
      ok: true,
      value: [
        { path: "src/a.ts", body: "one" },
        { path: "src/a.ts", body: "two" },
      ],
    });
    const request = { replayOnRateLimit: false, retries: 0 };
    expect(graphql.mock.calls.map(([, variables]) => variables)).toEqual([
      { id: "PRR_kwDOpending", cursor: null, request },
      { id: "PRR_kwDOpending", cursor: "next", request },
    ]);
  });

  it("passes on the wait a rate limit names", async () => {
    const graphql = vi.fn().mockRejectedValue(makeSecondaryLimitError(60));

    const result = await listPendingReviewComments(
      mockOctokit({ graphql }),
      "PRR_kwDOpending",
    );

    expect(result).toMatchObject({
      ok: false,
      error: {
        code: GitHubApiErrorCodes.RATE_LIMITED,
        retryAfterSeconds: 60,
      },
    });
  });

  it.each([
    ["a missing node", { node: null }],
    ["a list that never ends", makeCommentPage(["one"], "next")],
  ])("fails on %s", async (_case, page) => {
    const graphql = vi.fn().mockResolvedValue(page);
    const result = await listPendingReviewComments(
      mockOctokit({ graphql }),
      "PRR_kwDOpending",
    );

    expect(result.ok).toBe(false);
  });
});

describe("listCommentsForReview", () => {
  const PAGE_SIZE = 100;

  function makeRestPage(bodies: readonly string[]) {
    const data = bodies.map((body, index) => ({
      id: index,
      path: "src/a.ts",
      body,
    }));
    return { data };
  }

  const FULL_PAGE = makeRestPage(Array(PAGE_SIZE).fill("one"));

  it("reads every page of the review's comments", async () => {
    const listPage = vi
      .fn()
      .mockResolvedValueOnce(FULL_PAGE)
      .mockResolvedValueOnce(makeRestPage(["two"]));

    const result = await listCommentsForReview(
      mockOctokit({ listCommentsForReview: listPage }),
      { ...REF, reviewId: 512n },
    );

    expect.assert(result.ok);
    expect(result.value).toHaveLength(PAGE_SIZE + 1);
    expect(result.value.at(-1)).toEqual({ path: "src/a.ts", body: "two" });
    const review = {
      owner: "o",
      repo: "r",
      pull_number: 7,
      review_id: 512,
      per_page: PAGE_SIZE,
      request: { replayOnRateLimit: false, retries: 0 },
    };
    expect(listPage.mock.calls).toEqual([
      [{ ...review, page: 1 }],
      [{ ...review, page: 2 }],
    ]);
  });

  it.each([
    ["a list that never ends", FULL_PAGE],
    ["a comment without words", { data: [{ path: "src/a.ts" }] }],
  ])("fails on %s", async (_case, page) => {
    const result = await listCommentsForReview(
      mockOctokit({ listCommentsForReview: vi.fn().mockResolvedValue(page) }),
      { ...REF, reviewId: 512n },
    );

    expect(result.ok).toBe(false);
  });

  it("answers not found for a review that is gone", async () => {
    const listPage = vi.fn().mockRejectedValue(makeRequestError(404));

    const result = await listCommentsForReview(
      mockOctokit({ listCommentsForReview: listPage }),
      { ...REF, reviewId: 512n },
    );

    expect(result).toMatchObject({
      ok: false,
      error: { code: GitHubApiErrorCodes.NOT_FOUND },
    });
  });
});

describe.each([403, 429])("reading comments on a %i rate limit", (status) => {
  it.each([
    {
      api: "GraphQL",
      read: (octokit: Octokit) =>
        listPendingReviewComments(octokit, "PRR_kwDOpending"),
    },
    {
      api: "REST",
      read: (octokit: Octokit) =>
        listCommentsForReview(octokit, { ...REF, reviewId: 512n }),
    },
  ])("fails at once over $api, a submit is waiting", async ({ read }) => {
    const headers = {
      "content-type": "application/json",
      "x-ratelimit-remaining": "0",
      "x-ratelimit-reset": "0",
    };
    const fetchImpl = vi.fn(
      async () =>
        new Response(JSON.stringify({ message: "limited" }), {
          status,
          headers,
        }),
    );
    const token = `ghu_${crypto.randomUUID()}`;
    const octokit = createUserOctokit(token, { fetch: fetchImpl });

    const result = await read(octokit);

    expect(result).toMatchObject({
      ok: false,
      error: { code: GitHubApiErrorCodes.RATE_LIMITED },
    });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });
});

describe("deletePendingPullRequestReview", () => {
  it("deletes the pending review by its numeric id", async () => {
    const deletePendingReview = vi.fn().mockResolvedValue({ data: {} });
    const result = await deletePendingPullRequestReview(
      mockOctokit({ deletePendingReview }),
      { ...REF, reviewId: 512n },
    );

    expect(result.ok).toBe(true);
    expect(deletePendingReview).toHaveBeenCalledWith({
      owner: "o",
      repo: "r",
      pull_number: 7,
      review_id: 512,
    });
  });

  it("maps any other failure to a sanitized error", async () => {
    const deletePendingReview = vi
      .fn()
      .mockRejectedValue(makeRequestError(403));
    const result = await deletePendingPullRequestReview(
      mockOctokit({ deletePendingReview }),
      { ...REF, reviewId: 512n },
    );

    expect(result.ok).toBe(false);
    if (result.ok) {
      throw new Error("unreachable");
    }
    expect(result.error.code).toBe(GitHubApiErrorCodes.FORBIDDEN);
    expect(JSON.stringify(result.error)).not.toContain(LEAKED_TOKEN);
  });
});
