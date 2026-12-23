// The calls around one pending review on the viewer's bound repo client:
// open it, attach threads, submit it, and delete it when the submit cannot
// finish. The creates ride the client's retry-off runner, so a renewed
// re-run after a 401 cannot double-post.
import {
  GitHubApiErrorCodes,
  PullRequestReviewStates,
  type GitHubCall,
  type GitHubCallFailure,
  type PendingReview,
  type ReviewerRepoClient,
  type ReviewEvent,
  type SubmitPullRequestReviewInput,
} from "github";
import type { Mutable } from "types";
import {
  ReviewDeliveries,
  type CommentPin,
  type PendingReviewHeldFailure,
  type PendingReviewResult,
  type PostThread,
  type PublishDeps,
  type ReviewDelivery,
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

export function createThreadPoster(repo: ReviewerRepoClient): PostThread {
  return (thread) => repo.addPullRequestReviewThread(thread);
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

interface SentReview extends PendingReview {
  readonly prNumber: number;
  readonly reviewerId: bigint;
  /** The inline comments it was sent with; any more are the reviewer's own. */
  readonly commentCount: number;
}

/**
 * What became of a review whose submit went out without a clear answer. GitHub
 * refuses to delete a submitted review, so a delete it accepts proves this one
 * never landed and never will. One that holds comments added on GitHub since
 * is kept, for the reviewer to submit or discard there.
 */
export async function resolveReviewDelivery(
  repo: ReviewerRepoClient,
  { prNumber, reviewerId, reviewId, reviewNodeId, commentCount }: SentReview,
): Promise<ReviewDelivery> {
  const listed = await repo.listReviewsByAuthor({
    prNumber,
    authorId: reviewerId,
  });
  if (!listed.ok) {
    return ReviewDeliveries.UNKNOWN;
  }
  const sent = listed.value.find((review) => review.reviewId === reviewId);
  const landed =
    sent !== undefined && sent.state !== PullRequestReviewStates.PENDING;
  if (landed) {
    return ReviewDeliveries.LANDED;
  }
  const counted = await repo.countPendingReviewComments(reviewNodeId);
  // One already gone has nothing to lose, and the delete below confirms it.
  if (!counted.ok && counted.error.code !== GitHubApiErrorCodes.NOT_FOUND) {
    return ReviewDeliveries.UNKNOWN;
  }
  if (counted.ok && counted.value > commentCount) {
    return ReviewDeliveries.HELD;
  }
  const deleted = await repo.deletePendingPullRequestReview({
    prNumber,
    reviewId,
  });
  return deleted.ok ? ReviewDeliveries.DISCARDED : ReviewDeliveries.UNKNOWN;
}

export async function discardPendingReview(
  deps: PublishDeps,
  prNumber: number,
  pending: PendingReview,
): Promise<void> {
  const message = "pending review left behind after a failed submit";
  const reviewId = String(pending.reviewId);
  try {
    const deleted = await deps.repo.deletePendingPullRequestReview({
      prNumber,
      reviewId: pending.reviewId,
    });
    if (!deleted.ok) {
      deps.log.warn(message, { reviewId, kind: deleted.error.code });
    }
  } catch (deleteError) {
    deps.log.warn(message, { reviewId, err: deleteError });
  }
}
