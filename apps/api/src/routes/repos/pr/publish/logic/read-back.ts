// Whether a pending review holds exactly what was sent. Nobody but its author
// sees it until the submit, so a difference found here is never published.
import {
  GitHubApiErrorCodes,
  ReviewSubjectTypes,
  type GitHubCallFailure,
  type PendingReviewComment,
  type PendingReviewThread,
  type PendingReviewThreads,
  type ReviewerRepoClient,
} from "github";
import type { Result } from "types/utils";
import {
  UnsettledCauses,
  type PendingReviewCheck,
  type PublishComment,
  type SubmitUnconfirmedFailure,
  type ThreadsUnsettledFailure,
} from "../types";
import { isFileGitHubAnchor, shapePendingComment } from "./anchor";
import {
  matchComments,
  normalizeCommentBody,
  shapeCommentKey,
} from "./pending-review";

type LineRange = Pick<
  PendingReviewThread,
  "line" | "side" | "startLine" | "startSide"
>;

/** A range without a start begins on its own line. */
function readLineRange(range: LineRange): readonly unknown[] {
  const { line, side, startLine = line, startSide = side } = range;
  return [startSide, startLine, side, line];
}

function isThreadOfComment(
  thread: PendingReviewThread,
  comment: PublishComment,
): boolean {
  const { anchor } = comment;
  const sent = shapePendingComment(comment);
  if (shapeCommentKey(thread) !== shapeCommentKey(sent)) {
    return false;
  }

  if (isFileGitHubAnchor(anchor)) {
    return thread.subjectType === anchor.subjectType;
  }
  const held = readLineRange(thread);
  const asked = readLineRange(anchor);
  return (
    thread.subjectType === ReviewSubjectTypes.LINE &&
    held.every((edge, index) => edge === asked[index])
  );
}

function shapeUnread(
  error: GitHubCallFailure,
): Result<never, ThreadsUnsettledFailure> {
  const cause = UnsettledCauses.UNANSWERED;
  return { ok: false, error: { kind: "threads-unsettled", cause, error } };
}

const UNCONFIRMED = {
  ok: false,
  error: { kind: "submit-unconfirmed" },
} as const;
const DIFFERENT_THREADS = {
  ok: false,
  error: {
    kind: "threads-unsettled",
    cause: UnsettledCauses.UNVERIFIED,
    error: {
      code: GitHubApiErrorCodes.REQUEST_FAILED,
      message: "failed to verify pending review: GitHub holds other comments",
    },
  },
} as const;

type CheckResult = Result<
  void,
  ThreadsUnsettledFailure | SubmitUnconfirmedFailure
>;

/**
 * Whether the reviewer wrote on the review meanwhile. They can edit only the
 * words of a thread the submit attached, so one in the wrong place is GitHub's
 * doing. Any other comment is theirs unless it is a sent one still missing.
 */
function holdsReviewersWords(
  { threads, otherComments }: PendingReviewThreads,
  comments: readonly PublishComment[],
): boolean {
  const sentBodies = new Set(
    comments.map(({ body }) => normalizeCommentBody(body)),
  );
  const hasEditedThread = threads.some(
    ({ body }) => !sentBodies.has(normalizeCommentBody(body)),
  );

  const held: readonly PendingReviewComment[] = [...threads, ...otherComments];
  const sent = comments.map(shapePendingComment);
  const sentAndHeld = new Set(matchComments(held, sent));
  const hasAddedComment = otherComments.some(
    (comment) => !sentAndHeld.has(comment),
  );
  return hasEditedThread || hasAddedComment;
}

/** Deleting a review with the reviewer's words in it would lose them. */
function shapeDifference(
  read: PendingReviewThreads,
  comments: readonly PublishComment[],
): CheckResult {
  return holdsReviewersWords(read, comments) ? UNCONFIRMED : DIFFERENT_THREADS;
}

/**
 * GitHub itself answered for each thread sent alone. Only the number of
 * comments is checked, and only after a restart: a higher one means the
 * deleted review left some over.
 */
async function verifyLoneThreads(
  repo: ReviewerRepoClient,
  { pending, attempt, comments, landed }: PendingReviewCheck,
): Promise<CheckResult> {
  if (!attempt.isRestart) {
    return { ok: true, value: undefined };
  }
  const held = await repo.listPendingReviewComments(pending.reviewNodeId);
  if (!held.ok) {
    return shapeUnread(held.error);
  }
  if (held.value.length !== landed.length) {
    const read = { threads: [], otherComments: held.value };
    return shapeDifference(read, comments);
  }
  return { ok: true, value: undefined };
}

/** Threads that shared a request are compared one by one, in order. */
async function verifySharedThreads(
  repo: ReviewerRepoClient,
  { pending, comments, landed }: PendingReviewCheck,
): Promise<CheckResult> {
  const { reviewNodeId } = pending;
  const threadIds = landed.map(({ threadId }) => threadId);
  const read = await repo.readPendingReviewThreads({ reviewNodeId, threadIds });
  if (!read.ok) {
    return shapeUnread(read.error);
  }
  const { threads, otherComments } = read.value;
  const isExact = landed.every(({ comment }, index) => {
    const thread = threads[index];
    return thread !== undefined && isThreadOfComment(thread, comment);
  });
  if (!isExact || otherComments.length > 0) {
    return shapeDifference(read.value, comments);
  }
  return { ok: true, value: undefined };
}

/** Whether the review holds the threads that landed, and nothing else. */
export async function verifyPendingReview(
  repo: ReviewerRepoClient,
  check: PendingReviewCheck,
): Promise<CheckResult> {
  const isShared = check.attempt.threadsPerRequest > 1;
  return isShared
    ? verifySharedThreads(repo, check)
    : verifyLoneThreads(repo, check);
}
