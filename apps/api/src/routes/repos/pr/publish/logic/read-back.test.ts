import {
  GitHubApiErrorCodes,
  type PendingReviewComment,
  type PendingReviewThread,
  type ReviewerRepoClient,
} from "github";
import { describe, expect, it, vi } from "vitest";
import {
  UnsettledCauses,
  type GitHubAnchor,
  type LandedThread,
  type PendingReviewCheck,
  type PendingReviewAttempt,
} from "../types";
import { planFirstAttempt } from "./attempts";
import { verifyPendingReview } from "./read-back";

const PENDING = { reviewId: 1n, reviewNodeId: "PRR_1" };
const TOGETHER = planFirstAttempt(10);
const ALONE = planFirstAttempt(1);
const ALONE_AGAIN: PendingReviewAttempt = { ...ALONE, isRestart: true };

function makeLanded(anchor: GitHubAnchor, body: string): LandedThread {
  return { threadId: `PRRT_${body}`, comment: { anchor, body } };
}

const LANDED = [
  makeLanded({ path: "src/a.ts", line: 3, side: "RIGHT" }, "line"),
  makeLanded({ path: "src/b.ts", subjectType: "file" }, "file"),
  makeLanded(
    {
      path: "src/c.ts",
      line: 9,
      side: "RIGHT",
      startLine: 8,
      startSide: "LEFT",
    },
    "range",
  ),
];

const LINE = {
  path: "src/a.ts",
  subjectType: "line",
  side: "RIGHT",
  line: 3,
  body: "line",
} as const;
const FILE = {
  path: "src/b.ts",
  subjectType: "file",
  side: "RIGHT",
  line: 1,
  body: "file",
} as const;
const RANGE = {
  path: "src/c.ts",
  subjectType: "line",
  side: "RIGHT",
  line: 9,
  startLine: 8,
  startSide: "LEFT",
  body: "range",
} as const;

const OWN_COPY = { path: "src/a.ts", body: "line" };
const REVIEWERS_OWN = { path: "src/a.ts", body: "typed on GitHub" };

function stubRepo(
  threads: readonly PendingReviewThread[],
  otherComments: readonly PendingReviewComment[] = [],
) {
  const reads = {
    readPendingReviewThreads: vi.fn(async () => ({
      ok: true,
      value: { threads, otherComments },
    })),
    listPendingReviewComments: vi.fn(async () => ({
      ok: true,
      value: otherComments,
    })),
  };
  return { reads, repo: reads as unknown as ReviewerRepoClient };
}

function makeCheck(attempt: PendingReviewAttempt): PendingReviewCheck {
  const comments = LANDED.map(({ comment }) => comment);
  return { pending: PENDING, attempt, comments, landed: LANDED };
}

function verifyHeld(
  threads: readonly PendingReviewThread[],
  otherComments?: readonly PendingReviewComment[],
) {
  const { repo } = stubRepo(threads, otherComments);
  return verifyPendingReview(repo, makeCheck(TOGETHER));
}

describe("verifyPendingReview", () => {
  it("passes a review that holds every thread as sent", async () => {
    const { reads, repo } = stubRepo([LINE, FILE, RANGE]);

    const result = await verifyPendingReview(repo, makeCheck(TOGETHER));

    expect(result).toEqual({ ok: true, value: undefined });
    expect(reads.readPendingReviewThreads).toHaveBeenCalledWith({
      reviewNodeId: "PRR_1",
      threadIds: LANDED.map(({ threadId }) => threadId),
    });
  });

  it("passes a body and a single line GitHub spells its own way", async () => {
    const respelled = {
      ...LINE,
      body: "line  \r\n",
      startLine: 3,
      startSide: "RIGHT",
    } as const;

    expect(await verifyHeld([respelled, FILE, RANGE])).toMatchObject({
      ok: true,
    });
  });

  it.each([
    { held: "a comment missing", threads: [LINE, FILE] },
    {
      held: "a comment under another thread",
      threads: [FILE, RANGE],
      others: [OWN_COPY],
    },
    { held: "a thread twice", threads: [LINE, LINE, FILE, RANGE] },
    { held: "another order", threads: [FILE, LINE, RANGE] },
    { held: "another file", threads: [{ ...LINE, path: "x" }, FILE, RANGE] },
    { held: "another line", threads: [{ ...LINE, line: 4 }, FILE, RANGE] },
    {
      held: "the other side",
      threads: [{ ...LINE, side: "LEFT" as const }, FILE, RANGE],
    },
    {
      held: "the words of another comment",
      threads: [{ ...LINE, body: "file" }, FILE, RANGE],
    },
    {
      held: "a shorter range",
      threads: [LINE, FILE, { ...RANGE, startLine: 9 }],
    },
    {
      held: "a line for a file",
      threads: [LINE, { ...FILE, subjectType: "line" as const }, RANGE],
    },
  ])("refuses a review that holds $held", async ({ threads, others }) => {
    expect(await verifyHeld(threads, others)).toMatchObject({
      ok: false,
      error: { cause: UnsettledCauses.UNVERIFIED },
    });
  });

  it.each([
    {
      own: "a comment",
      attempt: TOGETHER,
      threads: [LINE, FILE, RANGE],
      others: [REVIEWERS_OWN],
    },
    {
      own: "a second copy of a comment",
      attempt: TOGETHER,
      threads: [LINE, FILE, RANGE],
      others: [OWN_COPY],
    },
    {
      own: "an edit of a comment",
      attempt: TOGETHER,
      threads: [{ ...LINE, body: "line, reworded" }, FILE, RANGE],
      others: [],
    },
    {
      own: "a comment, after a restart one by one",
      attempt: ALONE_AGAIN,
      threads: [],
      others: [REVIEWERS_OWN],
    },
  ])(
    "leaves the reviewer a review that holds $own of theirs",
    async ({ attempt, threads, others }) => {
      const { repo } = stubRepo(threads, others);

      expect(await verifyPendingReview(repo, makeCheck(attempt))).toEqual({
        ok: false,
        error: { kind: "submit-unconfirmed" },
      });
    },
  );

  it("reads nothing for threads sent alone the first time", async () => {
    const { reads, repo } = stubRepo([]);

    const result = await verifyPendingReview(repo, makeCheck(ALONE));

    expect(result.ok).toBe(true);
    expect(reads.readPendingReviewThreads).not.toHaveBeenCalled();
    expect(reads.listPendingReviewComments).not.toHaveBeenCalled();
  });

  it.each([
    { count: 3, ok: true },
    { count: 4, ok: false },
    { count: 2, ok: false },
  ])(
    "answers $ok for $count comments after a restart one by one",
    async ({ count, ok }) => {
      const held = Array.from({ length: count }, () => OWN_COPY);
      const { reads, repo } = stubRepo([], held);

      const result = await verifyPendingReview(repo, makeCheck(ALONE_AGAIN));

      expect(result.ok).toBe(ok);
      expect(reads.readPendingReviewThreads).not.toHaveBeenCalled();
    },
  );

  it.each([
    { read: "the read-back", attempt: TOGETHER },
    { read: "the count", attempt: ALONE_AGAIN },
  ])("answers unanswered when $read fails", async ({ attempt }) => {
    const error = { code: GitHubApiErrorCodes.REQUEST_FAILED, message: "down" };
    const refuse = async () => ({ ok: false, error });
    const repo = {
      readPendingReviewThreads: refuse,
      listPendingReviewComments: refuse,
    } as unknown as ReviewerRepoClient;

    const result = await verifyPendingReview(repo, makeCheck(attempt));

    expect(result).toEqual({
      ok: false,
      error: {
        kind: "threads-unsettled",
        cause: UnsettledCauses.UNANSWERED,
        error,
      },
    });
  });
});
