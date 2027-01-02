import {
  GitHubApiErrorCodes,
  ReviewSubjectTypes,
  type AddReviewThreadInput,
  type GitHubApiErrorCode,
  type GitHubCallFailure,
  type ReviewThread,
  type ReviewThreadOutcomes,
} from "github";
import type { Result } from "types/utils";
import { describe, expect, it, vi } from "vitest";
import {
  UnsettledCauses,
  type LandedThread,
  type PublishComment,
} from "../types";
import { postReviewThreads } from "./threads";

const FILE_COMMENT: PublishComment = {
  anchor: { path: "src/app.ts", subjectType: ReviewSubjectTypes.FILE },
  body: "on the file",
};
const LINE_COMMENT: PublishComment = {
  anchor: { path: "src/a.ts", line: 12, side: "RIGHT" },
  body: "anchored note",
};
const RANGE_COMMENT: PublishComment = {
  anchor: {
    path: "src/b.ts",
    line: 30,
    side: "LEFT",
    startLine: 25,
    startSide: "LEFT",
  },
  body: "multi-line note",
};

type PostResult = Result<ReviewThread, GitHubCallFailure>;
type PostTogetherResult = Result<ReviewThreadOutcomes, GitHubCallFailure>;

const LANDED: ReviewThread = { threadId: "PRRT_x" };

function makeLandedResult(): PostResult {
  return { ok: true, value: LANDED };
}
function makeTogetherResult(
  ...outcomes: ReviewThreadOutcomes
): PostTogetherResult {
  return { ok: true, value: outcomes };
}
function makeRefusal(code: GitHubApiErrorCode): GitHubCallFailure {
  return { code, message: "failed to add pull request review thread" };
}

function makeRefusedResult(
  code: GitHubApiErrorCode,
): Result<never, GitHubCallFailure> {
  return { ok: false, error: makeRefusal(code) };
}

function makeLanded(comments: readonly PublishComment[]): LandedThread[] {
  return comments.map((comment) => ({ ...LANDED, comment }));
}

function hasNotExpired(): boolean {
  return false;
}

function takeNext<Answer>(queue: Answer[]): Answer {
  const next = queue.shift();
  if (next === undefined) {
    throw new Error("stub: no result queued");
  }
  return next;
}

function stubPoster(
  together: readonly PostTogetherResult[],
  alone: readonly PostResult[] = [],
) {
  const aloneQueue = [...alone];
  const togetherQueue = [...together];
  return {
    addPullRequestReviewThread: vi.fn(async (_input: AddReviewThreadInput) =>
      takeNext(aloneQueue),
    ),
    addPullRequestReviewThreads: vi.fn(
      async (_inputs: readonly AddReviewThreadInput[]) =>
        takeNext(togetherQueue),
    ),
  };
}

const TOGETHER = { hasExpired: hasNotExpired, threadsPerRequest: 10 };
const ALONE = { hasExpired: hasNotExpired, threadsPerRequest: 1 };
const COMMENTS = [LINE_COMMENT, FILE_COMMENT, RANGE_COMMENT];

function makeComments(count: number): PublishComment[] {
  return Array.from({ length: count }, (_, index) => ({
    ...LINE_COMMENT,
    body: `note ${index}`,
  }));
}

describe("postReviewThreads", () => {
  it("posts every comment in order in one request and lands them all", async () => {
    const poster = stubPoster([makeTogetherResult(LANDED, LANDED, LANDED)]);
    const result = await postReviewThreads(
      poster,
      "PRR_node",
      COMMENTS,
      TOGETHER,
    );

    expect(result).toEqual({
      ok: true,
      value: { landed: makeLanded(COMMENTS), rejected: [] },
    });
    expect(poster.addPullRequestReviewThread).not.toHaveBeenCalled();
    expect(poster.addPullRequestReviewThreads).toHaveBeenCalledTimes(1);
    const [inputs] = poster.addPullRequestReviewThreads.mock.calls[0] ?? [];
    expect(inputs).toEqual([
      expect.objectContaining({ path: "src/a.ts", line: 12, side: "RIGHT" }),
      {
        reviewNodeId: "PRR_node",
        subjectType: ReviewSubjectTypes.FILE,
        path: "src/app.ts",
        body: "on the file",
      },
      expect.objectContaining({ line: 30, startLine: 25, startSide: "LEFT" }),
    ]);
  });

  it("spends one request on every ten comments, in order", async () => {
    const full = Array.from({ length: 10 }, () => LANDED);
    const poster = stubPoster([
      makeTogetherResult(...full),
      makeTogetherResult(...full),
      makeTogetherResult(LANDED, LANDED, LANDED),
    ]);
    const comments = makeComments(23);

    const result = await postReviewThreads(
      poster,
      "PRR_node",
      comments,
      TOGETHER,
    );

    expect(result).toMatchObject({ ok: true, value: { rejected: [] } });
    const batches = poster.addPullRequestReviewThreads.mock.calls.map(
      ([inputs]) => inputs,
    );
    expect(batches.map((batch) => batch.length)).toEqual([10, 10, 3]);
    expect(batches.flat().map((input) => input.body)).toEqual(
      comments.map((comment) => comment.body),
    );
    expect(poster.addPullRequestReviewThread).not.toHaveBeenCalled();
  });

  it("sends a comment left on its own as a single thread", async () => {
    const poster = stubPoster([], [makeLandedResult()]);

    const result = await postReviewThreads(
      poster,
      "PRR_node",
      [LINE_COMMENT],
      TOGETHER,
    );

    expect(result).toMatchObject({ ok: true });
    expect(poster.addPullRequestReviewThreads).not.toHaveBeenCalled();
    expect(poster.addPullRequestReviewThread).toHaveBeenCalledTimes(1);
  });

  it("reports an anchor GitHub rejects again in its own request", async () => {
    const poster = stubPoster(
      [makeTogetherResult(LANDED, undefined, LANDED)],
      [makeRefusedResult(GitHubApiErrorCodes.ANCHOR_REJECTED)],
    );
    const result = await postReviewThreads(
      poster,
      "PRR_node",
      COMMENTS,
      TOGETHER,
    );

    expect(result).toEqual({
      ok: true,
      value: {
        landed: makeLanded([LINE_COMMENT, RANGE_COMMENT]),
        rejected: [FILE_COMMENT],
      },
    });
    expect(poster.addPullRequestReviewThread).toHaveBeenCalledTimes(1);
    expect(poster.addPullRequestReviewThread).toHaveBeenCalledWith(
      expect.objectContaining({ body: "on the file" }),
    );
  });

  it("lands a comment GitHub takes once it is sent on its own", async () => {
    const poster = stubPoster(
      [makeTogetherResult(LANDED, undefined, LANDED)],
      [makeLandedResult()],
    );
    const result = await postReviewThreads(
      poster,
      "PRR_node",
      COMMENTS,
      TOGETHER,
    );

    expect(result).toEqual({
      ok: true,
      value: { landed: makeLanded(COMMENTS), rejected: [] },
    });
  });

  it("keeps posting past a rejected anchor one thread at a time", async () => {
    const poster = stubPoster(
      [],
      [
        makeLandedResult(),
        makeRefusedResult(GitHubApiErrorCodes.ANCHOR_REJECTED),
        makeLandedResult(),
      ],
    );
    const result = await postReviewThreads(poster, "PRR_node", COMMENTS, ALONE);

    expect(result).toEqual({
      ok: true,
      value: {
        landed: makeLanded([LINE_COMMENT, RANGE_COMMENT]),
        rejected: [FILE_COMMENT],
      },
    });
    expect(poster.addPullRequestReviewThread).toHaveBeenCalledTimes(3);
    expect(poster.addPullRequestReviewThreads).not.toHaveBeenCalled();
  });

  it("stops at a transport failure of one thread and returns it whole", async () => {
    const poster = stubPoster(
      [],
      [
        makeLandedResult(),
        makeRefusedResult(GitHubApiErrorCodes.REQUEST_FAILED),
      ],
    );
    const result = await postReviewThreads(poster, "PRR_node", COMMENTS, ALONE);

    expect(result).toEqual(
      makeRefusedResult(GitHubApiErrorCodes.REQUEST_FAILED),
    );
    expect(poster.addPullRequestReviewThread).toHaveBeenCalledTimes(2);
  });

  it("answers unanswered when a request for several fails", async () => {
    const poster = stubPoster([
      makeRefusedResult(GitHubApiErrorCodes.REQUEST_FAILED),
    ]);

    const result = await postReviewThreads(
      poster,
      "PRR_node",
      makeComments(23),
      TOGETHER,
    );

    expect(result).toEqual({
      ok: false,
      error: {
        kind: "threads-unsettled",
        cause: UnsettledCauses.UNANSWERED,
        error: expect.objectContaining({
          code: GitHubApiErrorCodes.REQUEST_FAILED,
        }),
      },
    });
    expect(poster.addPullRequestReviewThreads).toHaveBeenCalledTimes(1);
    expect(poster.addPullRequestReviewThread).not.toHaveBeenCalled();
  });

  it.each([GitHubApiErrorCodes.FORBIDDEN, GitHubApiErrorCodes.NOT_FOUND])(
    "returns a %s refusal of several threads whole",
    async (code) => {
      const refused = makeRefusedResult(code);
      const poster = stubPoster([refused]);

      const result = await postReviewThreads(
        poster,
        "PRR_node",
        COMMENTS,
        TOGETHER,
      );

      expect(result).toEqual(refused);
    },
  );

  it.each([
    { named: "the wait GitHub names", retryAfterSeconds: 7, seconds: 7 },
    { named: "a minute", retryAfterSeconds: undefined, seconds: 60 },
  ])("resumes a limited request after $named", async (limit) => {
    vi.useFakeTimers({ now: 0 });
    const { retryAfterSeconds } = limit;
    const refusal = makeRefusal(GitHubApiErrorCodes.RATE_LIMITED);
    const error = { ...refusal, retryAfterSeconds } as GitHubCallFailure;
    const poster = stubPoster([{ ok: false, error }]);

    const result = await postReviewThreads(
      poster,
      "PRR_node",
      COMMENTS,
      TOGETHER,
    );
    vi.useRealTimers();

    expect(result).toMatchObject({
      ok: false,
      error: {
        cause: UnsettledCauses.RATE_LIMITED,
        resumeAt: new Date(limit.seconds * 1000),
      },
    });
    expect(poster.addPullRequestReviewThreads).toHaveBeenCalledTimes(1);
  });

  it("sends no rejected comment on its own past the deadline", async () => {
    const poster = stubPoster([makeTogetherResult(LANDED, undefined, LANDED)]);
    const hasExpired = vi.fn(
      () => poster.addPullRequestReviewThreads.mock.calls.length > 0,
    );

    const result = await postReviewThreads(poster, "PRR_node", COMMENTS, {
      hasExpired,
      threadsPerRequest: 10,
    });

    expect(result).toEqual({ ok: false, error: { kind: "publish-expired" } });
    expect(poster.addPullRequestReviewThread).not.toHaveBeenCalled();
  });

  it("lands nothing and posts nothing for an empty review", async () => {
    const poster = stubPoster([]);
    const result = await postReviewThreads(poster, "PRR_node", [], TOGETHER);

    expect(result).toEqual({ ok: true, value: { landed: [], rejected: [] } });
    expect(poster.addPullRequestReviewThread).not.toHaveBeenCalled();
    expect(poster.addPullRequestReviewThreads).not.toHaveBeenCalled();
  });
});
