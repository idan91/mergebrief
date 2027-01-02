import type { ReviewDestination } from "contract";
import type { Logger } from "logging";
import type { ReviewerRepoClient } from "github";
import {
  isReviewLeftOpen,
  ReviewAttemptStatuses,
  ReviewSessionErrorCodes,
  UNSENT_BODY,
  type DeliveredReview,
  type ReviewAttempt,
  type ClaimedReview,
} from "persistence";
import { ReviewOutcomes } from "types/reviews";
import type { Result } from "types/utils";
import type { PullRequestAccess } from "../../../../access/types";
import { FailureKinds } from "../../../../shared-errors/failures";
import { BadGateway } from "../../../../shared-errors/api-error";
import {
  fetchFreshRepository,
  resolveFreshRepositoryError,
} from "../../logic/fresh-repository";
import { deriveWriteDeadline, publishReview } from "../publish";
import {
  findPostedComments,
  readReviewDelivery,
} from "../publish/logic/pending-review";
import { normalizeLineEndings } from "../publish/logic/in-doubt";
import { ReviewDeliveries, type PublishedReview } from "../publish/types";
import { shapeReviewComment } from "./logic/destination";
import { sharedCommentsSchema } from "./schemas";
import type {
  ReviewerAttempts,
  SettleReviewsResult,
  SubmitReviewFailure,
  SubmitReviewRequest,
  SubmitReviewResult,
} from "./types";

const STALE = { ok: false, error: { kind: "review-stale" } } as const;
const UNKNOWN = { ok: false, error: { kind: "submit-unconfirmed" } } as const;
const NOT_DELIVERED = {
  ok: false,
  error: { kind: "review-not-delivered" },
} as const;
const PREVIEW_EXPIRED = {
  ok: false,
  error: { kind: "review-preview-expired" },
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
  } catch (error) {
    log.error("session unrecorded after a submitted review", {
      reviewId: String(reviewId),
      err: error,
    });
  }
}

/** Without this record the review is settled only once the lease is over. */
async function recordLeftOpen(
  log: Logger,
  { key, attempts }: ReviewerAttempts,
  claim: string,
): Promise<void> {
  try {
    await attempts.leaveOpen(key, claim);
  } catch (error) {
    log.error("review left on GitHub went unrecorded", { err: error });
  }
}

/** A review GitHub was asked to open, and the comments it goes out with. */
interface OpenedReview {
  readonly reviewId: bigint;
  readonly reviewNodeId: string;
  readonly claim: string;
  readonly comments: readonly ReviewDestination[];
  /** Absent when its sender stopped before sending it. */
  readonly body?: string;
}

/** Nothing for one not opened yet, or whose sender may still be attaching. */
function readOpenedReview(row: ReviewAttempt): OpenedReview | undefined {
  const { reviewId, reviewNodeId, comments, publishClaim: claim } = row;
  const leftOpen = isReviewLeftOpen(row);
  const attaching = row.status === ReviewAttemptStatuses.CLAIMED && !leftOpen;
  const opened =
    reviewId !== null &&
    reviewNodeId !== null &&
    comments !== null &&
    claim !== null;
  if (attaching || !opened) {
    return undefined;
  }
  const parsed = sharedCommentsSchema.parse(JSON.parse(comments));
  const sent = { reviewId, reviewNodeId, claim, comments: parsed };
  const isBodyUnsent = leftOpen || row.body === UNSENT_BODY;
  return isBodyUnsent ? sent : { ...sent, body: row.body };
}

function isSameText(sent: string | undefined, held: string): boolean {
  return (
    sent !== undefined &&
    normalizeLineEndings(sent).trim() === normalizeLineEndings(held).trim()
  );
}

/**
 * What GitHub made of the review, with the comments it holds. One it no longer
 * has frees its drafts; one still pending is the reviewer's to finish there.
 */
async function settleDelivery(
  access: PullRequestAccess,
  { key, attempts }: ReviewerAttempts,
  opened: OpenedReview,
): Promise<Result<DeliveredReview, SubmitReviewFailure>> {
  const fresh = await fetchFreshRepository(access.github, access.repoId);
  if (!fresh.ok) {
    const refusal = resolveFreshRepositoryError(
      fresh.error.error,
      access.footing,
    );
    return refusal instanceof BadGateway ? UNKNOWN : fresh;
  }

  const repo = access.github.forRepo(fresh.value.ownerAndName);
  const { reviewId, reviewNodeId } = opened;
  const comments = opened.comments.map((destination) => ({
    path: destination.filePath,
    body: destination.body,
    destination,
  }));
  const delivery = await readReviewDelivery(repo, {
    reviewId,
    reviewNodeId,
    reviewerId: key.reviewerId,
    prNumber: access.prNumber,
  });
  if (delivery.kind === ReviewDeliveries.GONE) {
    await attempts.reject(key, opened.claim, "unsent");
    return NOT_DELIVERED;
  }
  if (delivery.kind === ReviewDeliveries.PENDING) {
    return HELD;
  }
  if (delivery.kind === ReviewDeliveries.UNKNOWN) {
    return UNKNOWN;
  }

  const found = await findPostedComments(repo, reviewNodeId, comments);
  if (found === undefined) {
    return UNKNOWN;
  }
  const posted = found.map(({ destination }) => destination);
  const { delivered } = delivery;
  const finishedOnGitHub = !isSameText(opened.body, delivered.body);
  return { ok: true, value: { ...delivered, posted, finishedOnGitHub } };
}

/**
 * Settle a review that was sent but never confirmed, or that its sender left
 * open: record it when GitHub holds it, free its drafts when GitHub never got
 * it.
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
  const opened = readOpenedReview(row);
  if (opened === undefined) {
    return UNKNOWN;
  }

  const { reviewId, claim } = opened;
  if (row.status === ReviewAttemptStatuses.CONFIRMED) {
    await recordSuccess(log, request, claim, { reviewId });
    return row.finishedOnGitHub
      ? shapeFinishedOnGitHub(reviewId, opened.comments)
      : shapeRecovered(reviewId, row.draftIds.length, opened.comments);
  }

  const settled = await settleDelivery(access, request, opened);
  if (!settled.ok) {
    return settled;
  }
  const { value: delivered } = settled;
  await recordSuccess(log, request, claim, { reviewId, delivered });
  const { posted, finishedOnGitHub } = delivered;
  if (!finishedOnGitHub || !posted) {
    return shapeRecovered(reviewId, row.draftIds.length, opened.comments);
  }
  return shapeFinishedOnGitHub(reviewId, posted);
}

/** It holds the comments found there and nothing folded: the body sent here never landed. */
function shapeFinishedOnGitHub(
  reviewId: bigint,
  posted: readonly unknown[],
): SubmitReviewResult {
  const commentsTotal = posted.length;
  const value = { reviewId, commentsTotal, commentsFolded: 0 };
  return { ok: true, value: { ...value, finishedOnGitHub: true } };
}

function shapeRecovered(
  reviewId: bigint,
  commentsTotal: number,
  inline: readonly unknown[],
): SubmitReviewResult {
  const commentsFolded = commentsTotal - inline.length;
  return { ok: true, value: { reviewId, commentsFolded, commentsTotal } };
}

/**
 * Settle every review this reviewer already sent on the pull request, so a
 * lost answer never blocks the next preview and never leads to a second post.
 * A caller names the preview whose answer it lost: that review may be recorded
 * here already, and the caller has not been told.
 */
export async function settleSentReviews(
  log: Logger,
  access: PullRequestAccess,
  { key, attempts }: ReviewerAttempts,
  unconfirmedPreviewId?: string,
): Promise<SettleReviewsResult> {
  const unsettled = await attempts.listUnsettled(key, unconfirmedPreviewId);
  for (const row of unsettled) {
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
      recordPending(pending) {
        const comments = JSON.stringify(drafts.map(shapeReviewComment));
        return attempts.pending(key, claim, { ...pending, comments });
      },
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
  const { key, previewId, attempts, checkOnly } = request;
  if (checkOnly) {
    const progress = await attempts.progress(key, previewId);
    if (!progress?.confirmed && !progress?.deliveryUncertain) {
      return NOT_DELIVERED;
    }
  }
  const reserved = await attempts.claim(key, previewId);
  if (!reserved.ok) {
    // The store refuses an expired preview and a frozen session alike.
    if (reserved.error.code === ReviewSessionErrorCodes.SESSION_FROZEN) {
      const progress = await attempts.progress(key, previewId);
      if (progress === undefined || progress.requiresNewPreview) {
        return PREVIEW_EXPIRED;
      }
    }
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
    if (sent.error.kind === "submit-unconfirmed") {
      await recordLeftOpen(log, request, claim);
    } else {
      await attempts.reject(key, claim, "unsent");
    }
    return sent;
  }
  await recordSuccess(log, request, claim, sent.value);
  return sent;
}
