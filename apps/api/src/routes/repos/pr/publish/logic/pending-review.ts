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
  type CommentPin,
  type PendingReviewHeldFailure,
  type PendingReviewResult,
  type PostThread,
  type PublishDeps,
  type ReviewDelivery,
} from "../types";
import { normalizeLineEndings } from "./in-doubt";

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
  /** The inline comments it was sent with; any other is the reviewer's own. */
  readonly comments: readonly PendingReviewComment[];
}

function shapeCommentKey({ path, body }: PendingReviewComment): string {
  const words = normalizeLineEndings(body).trim();
  return JSON.stringify([path, words]);
}

/** Whether every comment held on GitHub is one that was sent, each at most once. */
function holdsOnlySent(
  held: readonly PendingReviewComment[],
  sent: readonly PendingReviewComment[],
): boolean {
  const unmatched = sent.map(shapeCommentKey);
  return held.every((comment) => {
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
 * What became of a review whose submit went out without a clear answer. GitHub
 * refuses to delete a submitted review, so a delete it accepts proves this one
 * never landed and never will. One that holds a comment it was not sent with is
 * kept, for the reviewer to submit or discard there.
 */
export async function resolveReviewDelivery(
  repo: ReviewerRepoClient,
  { prNumber, reviewerId, reviewId, reviewNodeId, comments }: SentReview,
): Promise<ReviewDelivery> {
  const listed = await repo.listReviewsByAuthor({
    prNumber,
    authorId: reviewerId,
  });
  if (!listed.ok) {
    return { kind: ReviewDeliveries.UNKNOWN };
  }
  const review = listed.value.find((entry) => entry.reviewId === reviewId);
  if (review && review.state !== PullRequestReviewStates.PENDING) {
    return {
      kind: ReviewDeliveries.LANDED,
      delivered: shapeDelivered(review),
    };
  }
  const held = await repo.listPendingReviewComments(reviewNodeId);
  // One already gone has nothing to lose, and the delete below confirms it.
  if (!held.ok && held.error.code !== GitHubApiErrorCodes.NOT_FOUND) {
    return { kind: ReviewDeliveries.UNKNOWN };
  }
  if (held.ok && !holdsOnlySent(held.value, comments)) {
    return { kind: ReviewDeliveries.HELD };
  }
  const deleted = await repo.deletePendingPullRequestReview({
    prNumber,
    reviewId,
  });
  return {
    kind: deleted.ok ? ReviewDeliveries.DISCARDED : ReviewDeliveries.UNKNOWN,
  };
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
