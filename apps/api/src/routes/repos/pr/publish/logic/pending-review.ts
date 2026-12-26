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
  type PublishDeps,
  type ReviewDelivery,
  type ThreadPoster,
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

interface SentReview extends PendingReview {
  readonly prNumber: number;
  /** The inline comments it was sent with; any other is the reviewer's own. */
  readonly comments: readonly PendingReviewComment[];
}

export function shapeCommentKey({ path, body }: PendingReviewComment): string {
  const words = normalizeLineEndings(body).trim();
  return JSON.stringify([path, words]);
}

/** The comments of `wanted` that `present` also holds, each used once. */
function matchComments<Comment extends PendingReviewComment>(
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

/** False when the review may still be on GitHub. Never throws. */
export async function discardPendingReview(
  deps: PublishDeps,
  prNumber: number,
  pending: PendingReview,
): Promise<boolean> {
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
    return deleted.ok;
  } catch (deleteError) {
    deps.log.warn(message, { reviewId, err: deleteError });
    return false;
  }
}

/**
 * Only the request that sent a review may delete it. GitHub refuses to delete
 * a submitted one, so a delete it accepts proves the submit never landed. One
 * that holds a comment it was not sent with is the reviewer's to finish.
 */
export async function discardUnsentReview(
  deps: PublishDeps,
  sent: SentReview,
): Promise<boolean> {
  const held = await deps.repo.listPendingReviewComments(sent.reviewNodeId);
  if (!held.ok) {
    return false;
  }
  const ownComments = matchComments(held.value, sent.comments);
  const holdsOnlySent = ownComments.length === held.value.length;
  return holdsOnlySent && discardPendingReview(deps, sent.prNumber, sent);
}
