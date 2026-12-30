// Thread mutation tests: the LINE and FILE payload shapes, the three-way
// split between a rejected anchor (HTTP 200, `thread: null`, no errors), a
// GraphQL error and a transport error, and the sanitized failure paths.
// GraphQL is stubbed at the `octokit.graphql` interface.
import type { Octokit } from "octokit";
import { describe, expect, it, vi } from "vitest";
import { GitHubApiErrorCodes } from "../src/errors";
import { ReviewCommentSides } from "types/conversation";
import { createUserOctokit } from "../src/auth/oauth";
import {
  addPullRequestReviewThread,
  addPullRequestReviewThreads,
  ReviewSubjectTypes,
} from "../src/operations/review-thread";
import {
  LEAKED_TOKEN,
  UPSTREAM_TEXT,
  graphqlResponseError,
  makeSecondaryLimitError,
} from "./fixtures/graphql-error";

function mockGraphqlOctokit(graphql: ReturnType<typeof vi.fn>): Octokit {
  const stub = { graphql };
  return stub as unknown as Octokit;
}

const REVIEW_NODE_ID = "PRR_kwDOABCD";
const THREAD_ID = "PRRT_kwDOEFGH";

const LINE_INPUT = {
  reviewNodeId: REVIEW_NODE_ID,
  subjectType: ReviewSubjectTypes.LINE,
  path: "src/a.ts",
  line: 12,
  side: ReviewCommentSides.RIGHT,
  body: "anchored note",
} as const;

const FILE_INPUT = {
  reviewNodeId: REVIEW_NODE_ID,
  subjectType: ReviewSubjectTypes.FILE,
  path: "src/app.ts",
  body: "on the file",
} as const;

function makeThreadResponse(id: string | null): unknown {
  return {
    addPullRequestReviewThread: { thread: id === null ? null : { id } },
  };
}

function readSentInput(graphql: ReturnType<typeof vi.fn>): object {
  const [, variables] = graphql.mock.calls[0] ?? [];
  const input: unknown =
    typeof variables === "object" && variables !== null && "input" in variables
      ? variables.input
      : undefined;
  if (typeof input !== "object" || input === null) {
    throw new Error("expected a mutation input");
  }
  return input;
}

describe("addPullRequestReviewThread", () => {
  it("posts a single-line thread with line and side only", async () => {
    const graphql = vi.fn().mockResolvedValue(makeThreadResponse(THREAD_ID));
    const result = await addPullRequestReviewThread(
      mockGraphqlOctokit(graphql),
      LINE_INPUT,
    );

    expect(result.ok).toBe(true);
    if (!result.ok) {
      throw new Error("unreachable");
    }
    expect(result.value.threadId).toBe(THREAD_ID);
    const [mutation] = graphql.mock.calls[0] ?? [];
    expect(String(mutation)).toContain("addPullRequestReviewThread");
    expect(readSentInput(graphql)).toEqual({
      pullRequestReviewId: REVIEW_NODE_ID,
      path: "src/a.ts",
      body: "anchored note",
      subjectType: "LINE",
      line: 12,
      side: "RIGHT",
    });
  });

  it("posts a range thread with the start pair spelled out", async () => {
    const graphql = vi.fn().mockResolvedValue(makeThreadResponse(THREAD_ID));
    await addPullRequestReviewThread(mockGraphqlOctokit(graphql), {
      ...LINE_INPUT,
      line: 30,
      side: ReviewCommentSides.LEFT,
      startLine: 25,
      startSide: ReviewCommentSides.LEFT,
    });

    expect(readSentInput(graphql)).toMatchObject({
      subjectType: "LINE",
      line: 30,
      side: "LEFT",
      startLine: 25,
      startSide: "LEFT",
    });
  });

  it("posts a file thread with no line coordinate at all", async () => {
    const graphql = vi.fn().mockResolvedValue(makeThreadResponse(THREAD_ID));
    const result = await addPullRequestReviewThread(
      mockGraphqlOctokit(graphql),
      FILE_INPUT,
    );

    expect(result.ok).toBe(true);
    const sent = readSentInput(graphql);
    expect(sent).toEqual({
      pullRequestReviewId: REVIEW_NODE_ID,
      path: "src/app.ts",
      body: "on the file",
      subjectType: "FILE",
    });
    expect("line" in sent).toBe(false);
    expect("side" in sent).toBe(false);
    expect("startLine" in sent).toBe(false);
    expect("startSide" in sent).toBe(false);
  });

  it("reports a null thread on a 200 as a rejected anchor", async () => {
    const graphql = vi.fn().mockResolvedValue(makeThreadResponse(null));
    const result = await addPullRequestReviewThread(
      mockGraphqlOctokit(graphql),
      FILE_INPUT,
    );

    expect(result.ok).toBe(false);
    if (result.ok) {
      throw new Error("unreachable");
    }
    expect(result.error.code).toBe(GitHubApiErrorCodes.ANCHOR_REJECTED);
  });

  it("folds a thrown UNPROCESSABLE entry as a rejected anchor", async () => {
    const graphql = vi.fn().mockRejectedValue(
      graphqlResponseError([
        {
          type: "UNPROCESSABLE",
          message: "pull_request_review_thread.line must be part of the diff",
        },
      ]),
    );
    const result = await addPullRequestReviewThread(
      mockGraphqlOctokit(graphql),
      LINE_INPUT,
    );

    expect(result.ok).toBe(false);
    if (result.ok) {
      throw new Error("unreachable");
    }
    expect(result.error.code).toBe(GitHubApiErrorCodes.ANCHOR_REJECTED);
    expect(JSON.stringify(result.error)).not.toContain("part of the diff");
  });

  it("keeps a mixed errors array as a request failure", async () => {
    const graphql = vi.fn().mockRejectedValue(
      graphqlResponseError([
        { type: "RATE_LIMITED", message: "slow down" },
        { type: "UNPROCESSABLE", message: "line must be part of the diff" },
      ]),
    );
    const result = await addPullRequestReviewThread(
      mockGraphqlOctokit(graphql),
      LINE_INPUT,
    );

    expect(result.ok).toBe(false);
    if (result.ok) {
      throw new Error("unreachable");
    }
    expect(result.error.code).toBe(GitHubApiErrorCodes.RATE_LIMITED);
  });

  it("passes on the wait a rate limit names", async () => {
    const graphql = vi.fn().mockRejectedValue(makeSecondaryLimitError(60));

    const result = await addPullRequestReviewThread(
      mockGraphqlOctokit(graphql),
      LINE_INPUT,
    );

    expect(result).toMatchObject({
      ok: false,
      error: {
        code: GitHubApiErrorCodes.RATE_LIMITED,
        retryAfterSeconds: 60,
      },
    });
  });

  it("maps a GraphQL error to a sanitized request failure, not a rejection", async () => {
    const graphql = vi
      .fn()
      .mockRejectedValue(
        graphqlResponseError([{ type: "FORBIDDEN", message: "no access" }]),
      );
    const result = await addPullRequestReviewThread(
      mockGraphqlOctokit(graphql),
      LINE_INPUT,
    );

    expect(result.ok).toBe(false);
    if (result.ok) {
      throw new Error("unreachable");
    }
    expect(result.error.code).toBe(GitHubApiErrorCodes.FORBIDDEN);
    const serialized = JSON.stringify(result.error);
    expect(serialized).not.toContain(LEAKED_TOKEN);
    expect(serialized).not.toContain(UPSTREAM_TEXT);
    expect(serialized).not.toContain("no access");
  });

  it("flags an ill-shaped mutation response as a request failure", async () => {
    const graphql = vi
      .fn()
      .mockResolvedValue({ addPullRequestReviewThread: { thread: { id: 1 } } });
    const result = await addPullRequestReviewThread(
      mockGraphqlOctokit(graphql),
      LINE_INPUT,
    );

    expect(result.ok).toBe(false);
    if (result.ok) {
      throw new Error("unreachable");
    }
    expect(result.error.code).toBe(GitHubApiErrorCodes.REQUEST_FAILED);
  });
});

describe("addPullRequestReviewThreads", () => {
  const INPUTS = [LINE_INPUT, FILE_INPUT, LINE_INPUT] as const;
  const LANDED = { thread: { id: THREAD_ID } };
  const REJECTION = {
    type: "UNPROCESSABLE",
    message: "pull_request_review_thread.line must be part of the diff",
  };

  /** What octokit throws for a 200 that carries errors beside its data. */
  function makePartialError(
    data: unknown,
    errors: ReadonlyArray<{ type: string; message: string; path?: string[] }>,
  ): Error {
    return Object.assign(graphqlResponseError(errors), { data });
  }

  it("sends every thread in one request, in order", async () => {
    const graphql = vi
      .fn()
      .mockResolvedValue({ thread0: LANDED, thread1: LANDED, thread2: LANDED });

    const result = await addPullRequestReviewThreads(
      mockGraphqlOctokit(graphql),
      INPUTS,
    );

    const landed = { threadId: THREAD_ID };
    expect(result).toEqual({ ok: true, value: [landed, landed, landed] });
    expect(graphql).toHaveBeenCalledTimes(1);
    const [document, variables] = graphql.mock.calls[0] ?? [];
    expect(String(document).match(/thread\d(?=: addPull)/g)).toEqual([
      "thread0",
      "thread1",
      "thread2",
    ]);
    expect(variables).toEqual({
      thread0: {
        pullRequestReviewId: REVIEW_NODE_ID,
        subjectType: "LINE",
        path: "src/a.ts",
        line: 12,
        side: "RIGHT",
        body: "anchored note",
      },
      thread1: {
        pullRequestReviewId: REVIEW_NODE_ID,
        subjectType: "FILE",
        path: "src/app.ts",
        body: "on the file",
      },
      thread2: expect.objectContaining({ line: 12 }),
      request: { replayOnRateLimit: false },
    });
  });

  it.each([
    {
      shape: "an UNPROCESSABLE entry beside a null thread",
      arrange: (graphql: ReturnType<typeof vi.fn>) =>
        graphql.mockRejectedValue(
          makePartialError(
            {
              thread0: LANDED,
              thread1: { thread: null },
              thread2: LANDED,
            },
            [{ ...REJECTION, path: ["thread1"] }],
          ),
        ),
    },
    {
      shape: "an UNPROCESSABLE entry",
      arrange: (graphql: ReturnType<typeof vi.fn>) =>
        graphql.mockRejectedValue(
          makePartialError(
            { thread0: LANDED, thread1: null, thread2: LANDED },
            [{ ...REJECTION, path: ["thread1"] }],
          ),
        ),
    },
  ])("marks only the anchor $shape rejects", async ({ arrange }) => {
    const graphql = vi.fn();
    arrange(graphql);

    const result = await addPullRequestReviewThreads(
      mockGraphqlOctokit(graphql),
      INPUTS,
    );

    expect(result).toEqual({
      ok: true,
      value: [{ threadId: THREAD_ID }, undefined, { threadId: THREAD_ID }],
    });
  });

  it.each([
    {
      shape: "a thread with no answer",
      code: GitHubApiErrorCodes.REQUEST_FAILED,
      arrange: (graphql: ReturnType<typeof vi.fn>) =>
        graphql.mockResolvedValue({ thread0: LANDED, thread1: LANDED }),
    },
    {
      shape: "a null thread no error explains",
      code: GitHubApiErrorCodes.REQUEST_FAILED,
      arrange: (graphql: ReturnType<typeof vi.fn>) =>
        graphql.mockResolvedValue({
          thread0: LANDED,
          thread1: { thread: null },
          thread2: LANDED,
        }),
    },
    {
      shape: "a null thread beside another's rejection",
      code: GitHubApiErrorCodes.REQUEST_FAILED,
      arrange: (graphql: ReturnType<typeof vi.fn>) =>
        graphql.mockRejectedValue(
          makePartialError(
            { thread0: LANDED, thread1: null, thread2: { thread: null } },
            [{ ...REJECTION, path: ["thread1"] }],
          ),
        ),
    },
    {
      shape: "a thread over GitHub's resource limit",
      code: GitHubApiErrorCodes.REQUEST_FAILED,
      arrange: (graphql: ReturnType<typeof vi.fn>) =>
        graphql.mockRejectedValue(
          makePartialError(
            { thread0: LANDED, thread1: { thread: null }, thread2: null },
            [
              {
                type: "RESOURCE_LIMITS_EXCEEDED",
                message: "Resource limits for this query exceeded.",
                path: ["thread1", "thread"],
              },
              {
                type: "RESOURCE_LIMITS_EXCEEDED",
                message: "Resource limits for this query exceeded.",
                path: ["thread2"],
              },
            ],
          ),
        ),
    },
    {
      shape: "a null payload no error explains",
      code: GitHubApiErrorCodes.REQUEST_FAILED,
      arrange: (graphql: ReturnType<typeof vi.fn>) =>
        graphql.mockRejectedValue(
          makePartialError({ thread0: LANDED, thread1: null, thread2: null }, [
            { ...REJECTION, path: ["thread1"] },
          ]),
        ),
    },
    {
      shape: "a rejection that names no thread",
      code: GitHubApiErrorCodes.REQUEST_FAILED,
      arrange: (graphql: ReturnType<typeof vi.fn>) =>
        graphql.mockRejectedValue(
          makePartialError(
            { thread0: LANDED, thread1: null, thread2: LANDED },
            [REJECTION],
          ),
        ),
    },
    {
      shape: "an answer cut off before its data",
      code: GitHubApiErrorCodes.REQUEST_FAILED,
      arrange: (graphql: ReturnType<typeof vi.fn>) =>
        graphql.mockResolvedValue(undefined),
    },
    {
      shape: "a rejection beside a rate limit",
      code: GitHubApiErrorCodes.RATE_LIMITED,
      arrange: (graphql: ReturnType<typeof vi.fn>) =>
        graphql.mockRejectedValue(
          makePartialError({ thread0: LANDED, thread1: null, thread2: null }, [
            { ...REJECTION, path: ["thread1"] },
            { type: "RATE_LIMITED", message: "limited", path: ["thread2"] },
          ]),
        ),
    },
  ])("fails the whole request on $shape", async ({ code, arrange }) => {
    const graphql = vi.fn();
    arrange(graphql);

    const result = await addPullRequestReviewThreads(
      mockGraphqlOctokit(graphql),
      INPUTS,
    );

    expect(result).toMatchObject({ ok: false, error: { code } });
    expect(JSON.stringify(result)).not.toContain(LEAKED_TOKEN);
  });

  describe("on a rate limit, through octokit's own throttle", () => {
    const LIMITED_PART_WAY = {
      status: 200,
      headers: { "x-ratelimit-reset": "0" },
      body: {
        data: { thread0: LANDED, thread1: null, thread2: null },
        errors: [{ type: "RATE_LIMITED", message: "limited" }],
      },
    };
    const SECONDARY_LIMIT = {
      status: 403,
      headers: { "retry-after": "1" },
      body: { message: "You have exceeded a secondary rate limit" },
    };
    const SPENT_LIMIT = {
      status: 403,
      headers: {
        "x-ratelimit-remaining": "0",
        "x-ratelimit-reset": String(Math.floor(Date.now() / 1000) - 5),
      },
      body: { message: "API rate limit exceeded" },
    };
    const RETRY_AFTER_SECONDS = 5;
    const RETRY_PART_WAY = {
      ...LIMITED_PART_WAY,
      headers: {
        "retry-after": String(RETRY_AFTER_SECONDS),
        "x-ratelimit-reset": String(Math.floor(Date.now() / 1000) + 3600),
      },
    };
    const UNTIMED_LIMIT = { ...SECONDARY_LIMIT, headers: {} };
    const RESET_SECONDS = 120;
    const TIMED_PART_WAY = {
      ...LIMITED_PART_WAY,
      headers: {
        "x-ratelimit-reset": String(
          Math.floor(Date.now() / 1000) + RESET_SECONDS,
        ),
      },
    };

    interface StubbedAnswer {
      readonly status: number;
      readonly headers: Record<string, string>;
      readonly body: unknown;
    }

    function stubAnswer({ status, headers, body }: StubbedAnswer) {
      const answerHeaders = { "content-type": "application/json", ...headers };
      return vi.fn(
        async () =>
          new Response(JSON.stringify(body), {
            status,
            headers: answerHeaders,
          }),
      );
    }

    /** A token of its own, so no test waits in another's queue. */
    function buildThrottledOctokit(fetchImpl: typeof fetch): Octokit {
      const token = `ghu_${crypto.randomUUID()}`;
      return createUserOctokit(token, { retry: false, fetch: fetchImpl });
    }

    it.each([
      { limit: "a primary limit", answer: LIMITED_PART_WAY },
      { limit: "a secondary limit", answer: SECONDARY_LIMIT },
    ])("sends the threads once on $limit", async ({ answer }) => {
      const fetchImpl = stubAnswer(answer);
      const octokit = buildThrottledOctokit(fetchImpl);

      const result = await addPullRequestReviewThreads(octokit, INPUTS);

      expect(result).toMatchObject({
        ok: false,
        error: { code: GitHubApiErrorCodes.RATE_LIMITED },
      });
      expect(fetchImpl).toHaveBeenCalledTimes(1);
    });

    it.each([
      { limit: "retry-after", answer: SECONDARY_LIMIT, seconds: 1 },
      {
        limit: "retry-after under status 200",
        answer: RETRY_PART_WAY,
        seconds: RETRY_AFTER_SECONDS,
      },
      { limit: "the reset", answer: SPENT_LIMIT, seconds: 1 },
      { limit: "nothing", answer: UNTIMED_LIMIT, seconds: undefined },
    ])("passes on the wait $limit names", async ({ answer, seconds }) => {
      const octokit = buildThrottledOctokit(stubAnswer(answer));

      const result = await addPullRequestReviewThreads(octokit, INPUTS);

      expect(result).toMatchObject({
        ok: false,
        error: { code: GitHubApiErrorCodes.RATE_LIMITED },
      });
      const wait = !result.ok && result.error.retryAfterSeconds;
      expect(wait).toBe(seconds);
    });

    it("passes on the reset of a limit answered with status 200", async () => {
      const octokit = buildThrottledOctokit(stubAnswer(TIMED_PART_WAY));

      const result = await addPullRequestReviewThreads(octokit, INPUTS);

      expect.assert(!result.ok);
      const { retryAfterSeconds = 0 } = result.error;
      expect(retryAfterSeconds).toBeGreaterThan(RESET_SECONDS - 30);
      expect(retryAfterSeconds).toBeLessThanOrEqual(RESET_SECONDS + 1);
    });
  });
});
