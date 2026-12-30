// The calls around one pending review on the viewer's bound repo client:
// open it, attach threads, submit it, and delete it when the submit cannot
// finish. The creates ride the client's retry-off runner, so a renewed
// re-run after a 401 cannot double-post.
import {
  GitHubApiErrorCodes,
  PullRequestReviewStates,
  type AuthoredReview,
  type GitHubCall,
  type GitHubCallFailure,
  type PendingReview,
  type PendingReviewComment,
  type ReviewerRepoClient,
  type ReviewEvent,
  type SubmitPullRequestReviewInput,
} from "github";
import type { DeliveredReview } from "persistence";
import type { Mutable } from "types";
import { StateToOutcome } from "../consts";
import {
  ReviewDeliveries,
  UnsettledCauses,
  type CommentPin,
  type PendingReviewHeldFailure,
  type PendingReviewResult,
  type PublishDeps,
  type ReviewDelivery,
  type SentReview,
  type ThreadPoster,
  type UnsettledCause,
} from "../types";

export function isPendingReviewHeld(
  error: GitHubCallFailure | PendingReviewHeldFailure,
): error is PendingReviewHeldFailure {
  return "kind" in error && error.kind === "pending-review-held";
}

/** Ownership of an unrelated pending review is never consent to delete it. */
export async function openPendingReview(
  repo: ReviewerRepoClient,
  pin: CommentPin,
): Promise<PendingReviewResult> {
  const pending = await repo.createPullRequestReview(pin);
  if (
    !pending.ok &&
    pending.error.code === GitHubApiErrorCodes.PENDING_REVIEW_EXISTS
  ) {
    return { ok: false, error: { kind: "pending-review-held" } };
  }
  return pending;
}

export function createThreadPoster(repo: ReviewerRepoClient): ThreadPoster {
  return {
    postThread: (thread) => repo.addPullRequestReviewThread(thread),
    postThreads: (threads) => repo.addPullRequestReviewThreads(threads),
  };
}

export async function submitPendingReview(
  repo: ReviewerRepoClient,
  pending: PendingReview,
  event: ReviewEvent,
  body: string | undefined,
): GitHubCall<void> {
  const submission: Mutable<SubmitPullRequestReviewInput> = {
    reviewNodeId: pending.reviewNodeId,
    event,
  };
  if (body !== undefined) {
    submission.body = body;
  }
  return repo.submitPullRequestReview(submission);
}

interface ReviewLookup extends PendingReview {
  readonly prNumber: number;
  readonly reviewerId: bigint;
}

const LINE_BREAK = /\r\n?|\n/;

/**
 * A body without what GitHub may respell: line breaks, and the space at the
 * end of a line or around the whole.
 */
export function normalizeCommentBody(body: string): string {
  const lines = body.split(LINE_BREAK).map((line) => line.trimEnd());
  return lines.join("\n").trim();
}

export function shapeCommentKey({ path, body }: PendingReviewComment): string {
  return JSON.stringify([path, normalizeCommentBody(body)]);
}

/** The comments of `wanted` that `present` also holds, each used once. */
export function matchComments<Comment extends PendingReviewComment>(
  wanted: readonly Comment[],
  present: readonly PendingReviewComment[],
): Comment[] {
  const unmatched = present.map(shapeCommentKey);
  return wanted.filter((comment) => {
    const index = unmatched.indexOf(shapeCommentKey(comment));
    if (index === -1) {
      return false;
    }
    unmatched.splice(index, 1);
    return true;
  });
}

function shapeDelivered({ state, body }: AuthoredReview): DeliveredReview {
  const outcome = StateToOutcome[state];
  return outcome === undefined ? { body } : { outcome, body };
}

/**
 * What GitHub says became of a review, read without changing it: a review
 * still pending may be one another request is sending right now.
 */
export async function readReviewDelivery(
  repo: ReviewerRepoClient,
  { prNumber, reviewerId, reviewId, reviewNodeId }: ReviewLookup,
): Promise<ReviewDelivery> {
  const listed = await repo.listReviewsByAuthor({
    prNumber,
    authorId: reviewerId,
  });
  if (!listed.ok) {
    return { kind: ReviewDeliveries.UNKNOWN };
  }
  const review = listed.value.find((entry) => entry.reviewId === reviewId);
  if (review?.state === PullRequestReviewStates.PENDING) {
    return { kind: ReviewDeliveries.PENDING };
  }
  if (review) {
    return {
      kind: ReviewDeliveries.LANDED,
      delivered: shapeDelivered(review),
    };
  }

  // One missing from the list is gone only when its own id finds nothing.
  const held = await repo.listPendingReviewComments(reviewNodeId);
  if (held.ok) {
    return { kind: ReviewDeliveries.PENDING };
  }
  const gone = held.error.code === GitHubApiErrorCodes.NOT_FOUND;
  return { kind: gone ? ReviewDeliveries.GONE : ReviewDeliveries.UNKNOWN };
}

/** Which of these comments a review holds; a failed read answers `undefined`. */
export async function findPostedComments<Comment extends PendingReviewComment>(
  repo: ReviewerRepoClient,
  reviewNodeId: string,
  comments: readonly Comment[],
): Promise<Comment[] | undefined> {
  const held = await repo.listPendingReviewComments(reviewNodeId);
  return held.ok ? matchComments(comments, held.value) : undefined;
}

const LEFT_BEHIND = "pending review left behind after a failed submit";

/**
 * Delete a review known to hold nothing of the reviewer's own. False when it
 * may still be on GitHub. Never throws.
 */
async function deleteReview(
  deps: PublishDeps,
  sent: SentReview,
): Promise<boolean> {
  const reviewId = String(sent.reviewId);
  try {
    const deleted = await deps.repo.deletePendingPullRequestReview({
      prNumber: sent.prNumber,
      reviewId: sent.reviewId,
    });
    if (!deleted.ok) {
      deps.log.warn(LEFT_BEHIND, { reviewId, kind: deleted.error.code });
    }
    return deleted.ok;
  } catch (deleteError) {
    deps.log.warn(LEFT_BEHIND, { reviewId, err: deleteError });
    return false;
  }
}

/** GitHub counts GraphQL and REST limits apart, so REST may still answer. */
async function readHeldComments(
  repo: ReviewerRepoClient,
  { reviewId, reviewNodeId, prNumber }: SentReview,
): GitHubCall<readonly PendingReviewComment[]> {
  const held = await repo.listPendingReviewComments(reviewNodeId);
  if (held.ok || held.error.code === GitHubApiErrorCodes.NOT_FOUND) {
    return held;
  }
  return repo.listCommentsForReview({ prNumber, reviewId });
}

/** False as well when GitHub does not say what the review holds. Never throws. */
async function holdsOnlySentComments(
  deps: PublishDeps,
  sent: SentReview,
): Promise<boolean> {
  const reviewId = String(sent.reviewId);
  try {
    const held = await readHeldComments(deps.repo, sent);
    if (held.ok) {
      const ownComments = matchComments(held.value, sent.comments);
      return ownComments.length === held.value.length;
    }
    // The reviewer discarded it on GitHub, so nothing is left to lose.
    if (held.error.code === GitHubApiErrorCodes.NOT_FOUND) {
      return true;
    }
    deps.log.warn(LEFT_BEHIND, { reviewId, kind: held.error.code });
    return false;
  } catch (readError) {
    deps.log.warn(LEFT_BEHIND, { reviewId, err: readError });
    return false;
  }
}

/**
 * Only the request that sent a review may delete it. GitHub refuses to delete
 * a submitted one, so a delete it accepts proves the submit never landed. One
 * that holds a comment it was not sent with is the reviewer's to finish. False
 * when the review may still be on GitHub. Never throws.
 */
export async function discardUnsentReview(
  deps: PublishDeps,
  sent: SentReview,
): Promise<boolean> {
  const holdsOnlySent = await holdsOnlySentComments(deps, sent);
  return holdsOnlySent && deleteReview(deps, sent);
}

/**
 * Delete a review whose threads are unsettled. An unverified one was read just
 * now and holds nothing of the reviewer's, though GitHub may have put a comment
 * where a second look would not know it.
 */
export function discardUnsettledReview(
  deps: PublishDeps,
  sent: SentReview,
  cause: UnsettledCause,
): Promise<boolean> {
  return cause === UnsettledCauses.UNVERIFIED
    ? deleteReview(deps, sent)
    : discardUnsentReview(deps, sent);
}
