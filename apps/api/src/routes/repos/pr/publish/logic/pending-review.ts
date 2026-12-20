// The calls around one pending review on the viewer's bound repo client:
// open it, attach threads, submit it, and delete it when the submit cannot
// finish. The creates ride the client's retry-off runner, so a renewed
// re-run after a 401 cannot double-post.
import {
  GitHubApiErrorCodes,
  type GitHubCall,
  type GitHubCallFailure,
  type PendingReview,
  type ReviewerRepoClient,
  type ReviewEvent,
  type SubmitPullRequestReviewInput,
} from "github";
import {
  ReviewOutcomes,
  ReviewVerdictStates,
  type ReviewOutcome,
  type Mutable,
} from "types";
import type {
  CommentPin,
  PendingReviewHeldFailure,
  PendingReviewResult,
  PostThread,
  PublishDeps,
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

const SUBMITTED_STATE = {
  [ReviewOutcomes.COMMENT]: ReviewVerdictStates.COMMENTED,
  [ReviewOutcomes.APPROVE]: ReviewVerdictStates.APPROVED,
  [ReviewOutcomes.REQUEST_CHANGES]: ReviewVerdictStates.CHANGES_REQUESTED,
};

interface ExpectedReview extends CommentPin {
  readonly reviewerId: bigint;
  readonly reviewId: bigint;
  readonly outcome: ReviewOutcome;
  readonly body: string;
}

export async function readSubmitLanded(
  repo: ReviewerRepoClient,
  expected: ExpectedReview,
): Promise<boolean> {
  const listed = await repo.listReviewsByAuthor({
    prNumber: expected.prNumber,
    authorId: expected.reviewerId,
  });
  if (!listed.ok) {
    return false;
  }
  return listed.value.some(
    (review) =>
      review.reviewId === expected.reviewId &&
      review.commitId === expected.commitId &&
      review.state === SUBMITTED_STATE[expected.outcome] &&
      review.body === expected.body,
  );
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
