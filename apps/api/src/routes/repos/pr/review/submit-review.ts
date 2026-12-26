import type { Logger } from "logging";
import type { ReviewerRepoClient } from "github";
import {
  ReviewAttemptStatuses,
  type ReviewAttempt,
  type ClaimedReview,
} from "persistence";
import { ReviewOutcomes } from "types/reviews";
import type { PullRequestAccess } from "../../../../access/types";
import { FailureKinds } from "../../../../shared-errors/failures";
import { BadGateway } from "../../../../shared-errors/api-error";
import {
  fetchFreshRepository,
  resolveFreshRepositoryError,
} from "../../logic/fresh-repository";
import { deriveWriteDeadline, publishReview } from "../publish";
import { resolveReviewDelivery } from "../publish/logic/pending-review";
import { ReviewDeliveries, type PublishedReview } from "../publish/types";
import { shapeReviewComment } from "./logic/destination";
import { sharedCommentsSchema } from "./schemas";
import type {
  ReviewerAttempts,
  SettleReviewsResult,
  SubmitReviewRequest,
  SubmitReviewResult,
} from "./types";

const STALE = { ok: false, error: { kind: "review-stale" } } as const;
const UNKNOWN = { ok: false, error: { kind: "submit-unconfirmed" } } as const;
const NOT_DELIVERED = {
  ok: false,
  error: { kind: "review-not-delivered" },
} as const;
const HELD = { ok: false, error: { kind: "pending-review-held" } } as const;
const ALREADY_DELIVERED = {
  ok: false,
  error: { kind: "review-already-delivered" },
} as const;

type FoundReview = Pick<PublishedReview, "reviewId" | "delivered">;

async function recordSuccess(
  log: Logger,
  request: ReviewerAttempts,
  claim: string,
  { reviewId, delivered }: FoundReview,
) {
  try {
    await request.attempts.confirm(request.key, claim, reviewId, delivered);
  } catch {
    log.error("session unrecorded after a submitted review", {
      reviewId: String(reviewId),
    });
  }
}

/**
 * Settle a review that was sent but never confirmed: record it when GitHub
 * holds it, free its drafts when GitHub never got it.
 */
async function recover(
  log: Logger,
  access: PullRequestAccess,
  request: ReviewerAttempts,
  row: ReviewAttempt,
): Promise<SubmitReviewResult> {
  if (row.status === ReviewAttemptStatuses.REJECTED) {
    return NOT_DELIVERED;
  }
  const { reviewId, reviewNodeId, comments, publishClaim } = row;
  const sent =
    reviewId !== null &&
    reviewNodeId !== null &&
    comments !== null &&
    publishClaim !== null;
  if (!sent) {
    return UNKNOWN;
  }
  const inline = sharedCommentsSchema.parse(JSON.parse(comments));
  let found: FoundReview = { reviewId };
  if (row.status !== ReviewAttemptStatuses.CONFIRMED) {
    const fresh = await fetchFreshRepository(access.github, access.repoId);
    if (!fresh.ok) {
      const refusal = resolveFreshRepositoryError(
        fresh.error.error,
        access.footing,
      );
      return refusal instanceof BadGateway ? UNKNOWN : fresh;
    }
    const repo = access.github.forRepo(fresh.value.ownerAndName);
    const delivery = await resolveReviewDelivery(repo, {
      reviewId,
      reviewNodeId,
      comments: inline.map(({ filePath: path, body }) => ({ path, body })),
      reviewerId: request.key.reviewerId,
      prNumber: access.prNumber,
    });
    if (delivery.kind === ReviewDeliveries.DISCARDED) {
      await request.attempts.reject(request.key, publishClaim, "unsent");
      return NOT_DELIVERED;
    }
    if (delivery.kind === ReviewDeliveries.HELD) {
      return HELD;
    }
    if (delivery.kind === ReviewDeliveries.UNKNOWN) {
      return UNKNOWN;
    }
    found = { reviewId, delivered: delivery.delivered };
  }
  await recordSuccess(log, request, publishClaim, found);
  const commentsTotal = row.draftIds.length;
  return {
    ok: true,
    value: {
      reviewId,
      commentsFolded: commentsTotal - inline.length,
      commentsTotal,
    },
  };
}

/**
 * Settle every review this reviewer already sent on the pull request, so a
 * lost answer never blocks the next preview and never leads to a second post.
 */
export async function settleSentReviews(
  log: Logger,
  access: PullRequestAccess,
  { key, attempts }: ReviewerAttempts,
): Promise<SettleReviewsResult> {
  for (const row of await attempts.listDispatched(key)) {
    const { briefId, account } = row;
    const holder = { key: { ...key, briefId, account }, attempts };
    const settled = await recover(log, access, holder, row);
    if (settled.ok) {
      return ALREADY_DELIVERED;
    }
    if (settled.error.kind !== "review-not-delivered") {
      return settled;
    }
  }
  return { ok: true, value: undefined };
}

async function sendReview(
  log: Logger,
  repo: ReviewerRepoClient,
  prNumber: number,
  request: SubmitReviewRequest,
  review: ClaimedReview,
): Promise<SubmitReviewResult> {
  const pull = await repo.fetchPullRequest(prNumber);
  if (!pull.ok) {
    return {
      ok: false,
      error: {
        kind: FailureKinds.GITHUB_DENIED,
        phase: "resolve",
        error: pull.error,
      },
    };
  }
  const { span, key, attempts } = request;
  // A moved head is the reviewer's to accept: the review pins its own commit.
  // The same head on another base is a retarget, which nobody reviewed.
  const retargeted =
    pull.value.headSha === span.head && pull.value.baseSha !== span.base;
  if (retargeted) {
    return STALE;
  }
  const self =
    pull.value.authorLogin?.toLowerCase() === key.account.toLowerCase();
  if (self && review.outcome !== ReviewOutcomes.COMMENT) {
    return { ok: false, error: { kind: "submit-invalid" } };
  }
  const { claim, drafts } = review.claim;
  return publishReview(
    { repo, log },
    {
      pin: { prNumber, commitId: span.head },
      outcome: review.outcome,
      body: review.body,
      drafts,
      reviewerId: key.reviewerId,
      writeDeadline: deriveWriteDeadline(drafts),
      recordPending: (pending) => attempts.pending(key, claim, pending),
      recordDispatch(body, landed) {
        const comments = landed.map(shapeReviewComment);
        return attempts.dispatch(key, claim, {
          body,
          comments: JSON.stringify(comments),
        });
      },
    },
  );
}

export async function submitReview(
  log: Logger,
  access: PullRequestAccess,
  request: SubmitReviewRequest,
): Promise<SubmitReviewResult> {
  const { key, previewId, attempts } = request;
  const reserved = await attempts.claim(key, previewId);
  if (!reserved.ok) {
    return {
      ok: false,
      error: { kind: FailureKinds.SESSION_REJECTED, error: reserved.error },
    };
  }
  const review = reserved.value;
  if ("status" in review) {
    return recover(log, access, request, review);
  }

  const { claim } = review.claim;
  let sent: SubmitReviewResult;
  try {
    const fresh = await fetchFreshRepository(access.github, access.repoId);
    sent = fresh.ok
      ? await sendReview(
          log,
          access.github.forRepo(fresh.value.ownerAndName),
          access.prNumber,
          request,
          review,
        )
      : fresh;
  } catch (error) {
    await attempts.reject(key, claim, "interrupted");
    throw error;
  }
  if (!sent.ok) {
    if (sent.error.kind !== "submit-unconfirmed") {
      await attempts.reject(key, claim, "unsent");
    }
    return sent;
  }
  await recordSuccess(log, request, claim, sent.value);
  return sent;
}
