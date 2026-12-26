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
import { fetchFreshRepository } from "../../logic/fresh-repository";
import { deriveWriteDeadline, publishReview } from "../publish";
import { readSubmitLanded } from "../publish/logic/pending-review";
import { shapeReviewComment } from "./logic/destination";
import { sharedCommentsSchema } from "./schemas";
import type { SubmitReviewRequest, SubmitReviewResult } from "./types";

const STALE = { ok: false, error: { kind: "review-stale" } } as const;
const UNKNOWN = { ok: false, error: { kind: "submit-unconfirmed" } } as const;

async function recordSuccess(
  log: Logger,
  request: SubmitReviewRequest,
  claim: string,
  reviewId: bigint,
) {
  try {
    await request.attempts.confirm(request.key, claim, reviewId);
  } catch {
    log.error("session unrecorded after a submitted review", {
      reviewId: String(reviewId),
    });
  }
}

async function recover(
  log: Logger,
  access: PullRequestAccess,
  request: SubmitReviewRequest,
  row: ReviewAttempt,
): Promise<SubmitReviewResult> {
  if (row.status === ReviewAttemptStatuses.REJECTED) {
    return STALE;
  }
  const { reviewId, comments, publishClaim } = row;
  if (reviewId === null || comments === null || publishClaim === null) {
    return UNKNOWN;
  }
  if (row.status !== ReviewAttemptStatuses.CONFIRMED) {
    const fresh = await fetchFreshRepository(access.github, access.repoId);
    if (!fresh.ok) {
      return fresh;
    }
    const repo = access.github.forRepo(fresh.value.ownerAndName);
    const landed = await readSubmitLanded(repo, {
      reviewId,
      reviewerId: request.key.reviewerId,
      commitId: request.span.head,
      prNumber: access.prNumber,
      outcome: row.outcome,
      body: row.body,
    });
    if (!landed) {
      return UNKNOWN;
    }
  }
  await recordSuccess(log, request, publishClaim, reviewId);
  const inline = sharedCommentsSchema.parse(JSON.parse(comments));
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
  const changed =
    pull.value.baseSha !== span.base || pull.value.headSha !== span.head;
  if (changed) {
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
  await recordSuccess(log, request, claim, sent.value.reviewId);
  return sent;
}
