// Hono-free. Held drafts reach GitHub one of two ways: post-now sends one
// REST comment, Submit opens a PENDING review, attaches one GraphQL thread
// per comment and submits it with the verdict. Both shape the anchor through
// `readGitHubAnchor`, and every create rides the bound repo client's
// retry-off runner, because a replayed POST or mutation is a duplicate.
import {
  CredentialFailureCodes,
  type AuthoredReview,
  type GitHubCallFailure,
  type PendingReview,
  type ReviewerRepoClient,
} from "github";
import { traceStep, type Logger } from "logging";
import {
  PUBLISH_CLAIM_LEASE_MS,
  type ClaimStamp,
  type DeliveredReview,
} from "persistence";
import { HttpStatuses } from "types/http";
import type { Result } from "types/utils";
import { FailureKinds } from "../../../../shared-errors/failures";
import {
  OutcomeToEvent,
  REFUSED_CODES,
  REFUSED_STATUSES,
  WRITE_DEADLINE_MARGIN_MS,
} from "./consts";
import {
  shapeInlineCommentInput,
  shapePendingComment,
  shapePublishComment,
} from "./logic/anchor";
import { planFirstAttempt, planNextAttempt } from "./logic/attempts";
import { foldCommentsIntoBody } from "./logic/fold";
import {
  deriveLookupSince,
  hasReviewFoldedComment,
  matchPostedComment,
  partitionPendingReviewComments,
} from "./logic/in-doubt";
import {
  createThreadPoster,
  discardUnsentReview,
  discardUnsettledReview,
  isPendingReviewHeld,
  openPendingReview,
  readReviewDelivery,
  submitPendingReview,
} from "./logic/pending-review";
import { waitOutRateLimit } from "./logic/rate-limit";
import { verifyPendingReview } from "./logic/read-back";
import { buildSettlingRepoClient } from "./logic/settling-repo";
import { postReviewThreads } from "./logic/threads";
import {
  ReviewDeliveries,
  type ClaimLedger,
  type CommentPin,
  type CommentPublishFailure,
  type CommentPublishResult,
  type PendingReviewAttempt,
  type PostedCommentLookupResult,
  type PostedCommentQuery,
  type PostThreadsFailure,
  type PreparedSubmit,
  type PublishableDraft,
  type PublishComment,
  type PublishDeps,
  type PublishedReview,
  type ReviewPublishFailure,
  type ReviewPublishInput,
  type ReviewPublishResult,
  type SentReview,
  type SubmittableReview,
  type SubmitUnconfirmedFailure,
  type ThreadsUnsettledFailure,
  type ViewerReviewListResult,
} from "./types";

const EXPIRED = { ok: false, error: { kind: "publish-expired" } } as const;
const UNCONFIRMED = {
  ok: false,
  error: { kind: "submit-unconfirmed" },
} as const;

/** A GitHub refusal of a publish call, riding the failure whole. */
function shapeMutationDenied(
  error: GitHubCallFailure,
): Result<never, CommentPublishFailure> {
  return {
    ok: false,
    error: { kind: FailureKinds.GITHUB_DENIED, phase: "mutation", error },
  };
}

/**
 * Post one held draft as an inline review comment on the bound repo's
 * retry-off client. A 401'd POST created nothing, so the binding's renewed
 * re-run cannot double-post.
 */
export function publishComment(
  repo: ReviewerRepoClient,
  pin: CommentPin,
  draft: PublishableDraft,
): Promise<CommentPublishResult> {
  return traceStep("github.publish_comment", {}, async (span) => {
    const comment = shapePublishComment(draft);
    const input = shapeInlineCommentInput(comment, pin);
    const posted = await repo.createInlineReviewComment(input);
    if (!posted.ok) {
      span.markFailed();
      return shapeMutationDenied(posted.error);
    }
    return posted;
  });
}

/**
 * Whether GitHub answered that it did not run the submit. GraphQL refuses with
 * a code and no HTTP status, so either one settles it.
 */
function isSubmitRefused(error: GitHubCallFailure): boolean {
  const refusedByStatus =
    "status" in error && REFUSED_STATUSES.has(error.status);
  return refusedByStatus || REFUSED_CODES.has(error.code);
}

async function checkFailedSubmit(
  deps: PublishDeps,
  input: ReviewPublishInput,
  sent: SentReview,
  error: GitHubCallFailure,
): Promise<Result<DeliveredReview, ReviewPublishFailure>> {
  const refused = shapeMutationDenied(error);
  if (isSubmitRefused(error)) {
    await waitOutRateLimit(error, input.writeDeadline);
    return abandonReview(deps, sent, refused);
  }
  const { reviewId, reviewNodeId, prNumber } = sent;
  const delivery = await readReviewDelivery(deps.repo, {
    reviewId,
    reviewNodeId,
    prNumber,
    reviewerId: input.reviewerId,
  });
  if (delivery.kind === ReviewDeliveries.LANDED) {
    return { ok: true, value: delivery.delivered };
  }
  if (delivery.kind === ReviewDeliveries.GONE) {
    return refused;
  }
  if (delivery.kind === ReviewDeliveries.PENDING) {
    return abandonReview(deps, sent, refused);
  }
  return UNCONFIRMED;
}

/**
 * Delete a review that will not be submitted, then answer `failure`. One that
 * could not be deleted, or may hold the reviewer's own words, keeps its drafts
 * held: the reviewer can still submit it on GitHub, and freed drafts would then
 * post twice.
 */
async function abandonReview<Failure>(
  deps: PublishDeps,
  sent: SentReview,
  failure: Result<never, Failure>,
): Promise<Result<never, Failure | SubmitUnconfirmedFailure>> {
  const discarded = await discardUnsentReview(deps, sent);
  return discarded ? failure : UNCONFIRMED;
}

/** A review with unsettled threads stays open, for `openVerifiedReview` to judge. */
async function abandonThreads(
  deps: PublishDeps,
  input: ReviewPublishInput,
  sent: SentReview,
  error: PostThreadsFailure,
): Promise<Result<never, ReviewPublishFailure | ThreadsUnsettledFailure>> {
  if (!("kind" in error)) {
    await waitOutRateLimit(error, input.writeDeadline);
    return abandonReview(deps, sent, shapeMutationDenied(error));
  }
  if (error.kind === "threads-unsettled") {
    return { ok: false, error };
  }
  return abandonReview(deps, sent, { ok: false, error });
}

/**
 * A publish GitHub refused, or whose outcome nobody knows. A review the
 * viewer still holds and a lapsed claim are answers, not failed calls.
 */
function isPublishFault(error: ReviewPublishFailure): boolean {
  return (
    error.kind === FailureKinds.GITHUB_DENIED ||
    error.kind === "submit-unconfirmed"
  );
}

/**
 * Post the held drafts as one review on the viewer's retry-off creates. A
 * thread GitHub rejects is folded into the body. An ambiguous submission
 * keeps both the pending review and its durable reservation.
 */
export function publishReview(
  deps: PublishDeps,
  input: ReviewPublishInput,
): Promise<ReviewPublishResult> {
  const attributes = { "mergebrief.drafts": input.drafts.length };
  return traceStep("github.publish_review", attributes, async (span) => {
    const repo = buildSettlingRepoClient(deps.repo, input.writeDeadline);
    const published = await postReview({ ...deps, repo }, input);
    const publishFailed = !published.ok && isPublishFault(published.error);
    if (publishFailed) {
      span.markFailed();
    }
    return published;
  });
}

/** Attach the threads, check them, and fold the rejected ones into the body. */
async function attachThreads(
  deps: PublishDeps,
  input: ReviewPublishInput,
  sent: SentReview,
  comments: readonly PublishComment[],
  attempt: PendingReviewAttempt,
): Promise<
  Result<PreparedSubmit, ReviewPublishFailure | ThreadsUnsettledFailure>
> {
  const { reviewId, reviewNodeId } = sent;
  const pending: PendingReview = { reviewId, reviewNodeId };
  if (!(await input.recordPending(pending))) {
    await discardUnsentReview(deps, sent);
    return EXPIRED;
  }
  const threads = await postReviewThreads(
    createThreadPoster(deps.repo),
    reviewNodeId,
    comments,
    {
      hasExpired: () => hasWriteDeadlinePassed(input.writeDeadline),
      threadsPerRequest: attempt.threadsPerRequest,
    },
  );
  if (!threads.ok) {
    return abandonThreads(deps, input, sent, threads.error);
  }

  const { rejected } = threads.value;
  const landed = threads.value.landed.map(({ comment }) => comment);
  const verified = await verifyPendingReview(deps.repo, {
    pending,
    attempt,
    comments,
    landed: threads.value.landed,
  });
  if (!verified.ok) {
    return verified;
  }

  const body = foldCommentsIntoBody(input.body, rejected, comments.length);
  if (hasWriteDeadlinePassed(input.writeDeadline)) {
    return abandonReview(deps, sent, EXPIRED);
  }
  const landedDrafts = input.drafts.filter((_draft, index) => {
    const comment = comments[index];
    return comment !== undefined && landed.includes(comment);
  });
  const recorded =
    body !== undefined && (await input.recordDispatch(body, landedDrafts));
  if (!recorded || hasWriteDeadlinePassed(input.writeDeadline)) {
    return abandonReview(deps, sent, EXPIRED);
  }
  return { ok: true, value: { body, landed } };
}

/**
 * Take every step between a pending review and its submit. A throw deletes the
 * review, which nothing has submitted yet, and rethrows; a review it cannot
 * delete answers unconfirmed, so its drafts stay held. The delete never throws,
 * so it runs at most once on any exit.
 */
async function prepareReview(
  deps: PublishDeps,
  input: ReviewPublishInput,
  sent: SentReview,
  comments: readonly PublishComment[],
  attempt: PendingReviewAttempt,
): Promise<
  Result<PreparedSubmit, ReviewPublishFailure | ThreadsUnsettledFailure>
> {
  try {
    return await attachThreads(deps, input, sent, comments, attempt);
  } catch (error) {
    if (await discardUnsentReview(deps, sent)) {
      throw error;
    }
    deps.log.error("review submit stopped before it was sent", { err: error });
    return UNCONFIRMED;
  }
}

/**
 * Open the review the submit sends. One whose threads are unsettled is
 * deleted and opened again, sent in a way less can go wrong with, until
 * `planNextAttempt` has nothing left to try.
 */
async function openVerifiedReview(
  deps: PublishDeps,
  input: ReviewPublishInput,
  comments: readonly PublishComment[],
  attempt: PendingReviewAttempt,
): Promise<Result<SubmittableReview, ReviewPublishFailure>> {
  const opened = await openPendingReview(deps.repo, input.pin);
  if (!opened.ok) {
    if (isPendingReviewHeld(opened.error)) {
      return { ok: false, error: opened.error };
    }
    return shapeMutationDenied(opened.error);
  }

  const pending = opened.value;
  const sent: SentReview = {
    ...pending,
    prNumber: input.pin.prNumber,
    comments: comments.map(shapePendingComment),
  };
  const prepared = await prepareReview(deps, input, sent, comments, attempt);
  if (prepared.ok) {
    return { ok: true, value: { pending, prepared: prepared.value } };
  }
  const failure = prepared.error;
  if (failure.kind !== "threads-unsettled") {
    return { ok: false, error: failure };
  }

  const next = planNextAttempt(attempt, failure, input.writeDeadline);
  await waitOutRateLimit(failure.error, input.writeDeadline);
  if (!(await discardUnsettledReview(deps, sent, failure.cause))) {
    return UNCONFIRMED;
  }
  if (next === undefined) {
    return shapeMutationDenied(failure.error);
  }
  deps.log.warn("review threads unsettled, starting the review over", {
    cause: failure.cause,
    kind: failure.error.code,
    threadsPerRequest: next.threadsPerRequest,
  });
  return openVerifiedReview(deps, input, comments, next);
}

async function postReview(
  deps: PublishDeps,
  input: ReviewPublishInput,
): Promise<ReviewPublishResult> {
  const comments = input.drafts.map(shapePublishComment);

  const first = planFirstAttempt(comments.length);
  const opened = await openVerifiedReview(deps, input, comments, first);
  if (!opened.ok) {
    return opened;
  }
  const { pending, prepared } = opened.value;

  const event = OutcomeToEvent[input.outcome];
  const submitted = await submitPendingReview(
    deps.repo,
    pending,
    event,
    prepared.body,
  );
  const { landed } = prepared;
  const value: PublishedReview = {
    reviewId: pending.reviewId,
    commentsFolded: comments.length - landed.length,
    commentsTotal: comments.length,
  };
  if (!submitted.ok) {
    const checked = await checkFailedSubmit(
      deps,
      input,
      {
        ...pending,
        prNumber: input.pin.prNumber,
        comments: landed.map(shapePendingComment),
      },
      submitted.error,
    );
    if (!checked.ok) {
      return checked;
    }
    return { ok: true, value: { ...value, delivered: checked.value } };
  }
  return { ok: true, value };
}

/**
 * The review body as it would read if GitHub rejected every anchor: the
 * longest body a submit of these drafts can send.
 */
export function foldEveryDraftIntoBody(
  body: string | undefined,
  drafts: readonly PublishableDraft[],
): string | undefined {
  const comments = drafts.map(shapePublishComment);
  return foldCommentsIntoBody(body, comments, comments.length);
}

/**
 * The comment an earlier attempt posted for one of these drafts, looked up
 * among the PR's review comments since a little before that attempt's
 * claim. `undefined` means GitHub holds none. A draft found only in the
 * viewer's pending review, or a list cut short without a match, is a
 * failure, not an absence.
 */
export async function findPostedComment<Draft extends PublishableDraft>(
  repo: ReviewerRepoClient,
  prNumber: number,
  query: PostedCommentQuery<Draft>,
): Promise<PostedCommentLookupResult<Draft>> {
  const since = deriveLookupSince(query.claimedAt);
  const listed = await repo.listReviewCommentsSince({ prNumber, since });
  if (!listed.ok) {
    return shapeMutationDenied(listed.error);
  }

  const { comments, complete } = listed.value;
  const { published, pending } = partitionPendingReviewComments(
    comments,
    query.viewerReviews,
  );
  const match = matchPostedComment(published, query.drafts, query.viewerId);
  if (match !== undefined) {
    return { ok: true, value: match };
  }

  const held = matchPostedComment(pending, query.drafts, query.viewerId);
  if (held !== undefined) {
    return { ok: false, error: { kind: "draft-in-pending-review" } };
  }
  if (!complete) {
    return { ok: false, error: { kind: "listing-incomplete" } };
  }
  return { ok: true, value: undefined };
}

/** Every review the viewer holds on the PR, pending ones included. */
export async function listViewerReviews(
  repo: ReviewerRepoClient,
  prNumber: number,
  viewerId: bigint,
): Promise<ViewerReviewListResult> {
  return repo.listReviewsByAuthor({ prNumber, authorId: viewerId });
}

/**
 * Whether a review the viewer submitted since a little before the claim
 * holds the draft folded, anchor line and words: a Submit that folded the
 * draft leaves no comment to find, only that review's body.
 */
export function hasReviewFoldedDraft(
  viewerReviews: readonly AuthoredReview[],
  draft: PublishableDraft,
  claimedAt: Date,
): boolean {
  const since = deriveLookupSince(claimedAt);
  const comment = shapePublishComment(draft);
  return hasReviewFoldedComment(viewerReviews, comment, since);
}

/**
 * The last moment a claimed attempt may send a GitHub write: a margin inside
 * the lease, so no write leaves once another attempt may judge the claim in
 * doubt. Rows without a stamp count as claimed now.
 */
export function deriveWriteDeadline(rows: readonly ClaimStamp[]): Date {
  let claimedAt = Date.now();
  for (const row of rows) {
    if (row.publishClaimedAt !== null) {
      claimedAt = Math.min(claimedAt, row.publishClaimedAt.getTime());
    }
  }
  return new Date(
    claimedAt + PUBLISH_CLAIM_LEASE_MS - WRITE_DEADLINE_MARGIN_MS,
  );
}

export function hasWriteDeadlinePassed(deadline: Date): boolean {
  return Date.now() >= deadline.getTime();
}

/**
 * Whether the failed comment certainly never reached GitHub: nothing was
 * sent, or GitHub answered with a refusal. A 5xx or a lost answer may have
 * posted it.
 */
export function isCommentUnsent(failure: CommentPublishFailure): boolean {
  const { error } = failure;
  if (error.code === CredentialFailureCodes.CREDENTIAL_UNREADABLE) {
    return true;
  }
  const { status } = error;
  return status !== undefined && status < HttpStatuses.INTERNAL_SERVER_ERROR;
}

/**
 * Hand the drafts back after a publish that never reached GitHub. A failure
 * here leaves them held until the claim is in doubt; logged, never surfaced.
 */
export async function releaseUnsentClaim(
  ledger: ClaimLedger,
  log: Logger,
  claim: string,
): Promise<void> {
  const message = "publish claim stayed held after an unsent publish";
  try {
    const released = await ledger.release({ claim });
    if (!released.ok) {
      log.error(message, { reason: released.error.error.code });
    }
  } catch (releaseError) {
    log.error(message, { err: releaseError });
  }
}
