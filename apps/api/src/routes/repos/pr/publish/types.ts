import type {
  AddReviewThreadInput,
  AuthoredReview,
  GitHubCall,
  GitHubCallFailure,
  InlineReviewCommentResult,
  ListedReviewComment,
  PendingReview,
  PendingReviewComment,
  ReviewerRepoClient,
  ReviewSubjectTypes,
  ReviewThread,
  ReviewThreadOutcomes,
} from "github";
import type { Logger } from "logging";
import type {
  DeliveredReview,
  ReleaseClaimInput,
  ReviewDraftCommentRow,
  SettleClaimInput,
} from "persistence";
import type { Result, ReviewCommentSide, ReviewOutcome, ValueOf } from "types";
import type { GitHubDeniedFailure } from "../../../../shared-errors/failures";
import type { SessionWriteFailure } from "../session/types";

/** The viewer's client on the freshly resolved repository, plus the request log. */
export interface PublishDeps {
  readonly repo: ReviewerRepoClient;
  readonly log: Logger;
}

/** The PR and reviewed head every published comment pins to, on a bound repo client. */
export interface CommentPin {
  readonly prNumber: number;
  readonly commitId: string;
}

export interface LineGitHubAnchor {
  readonly path: string;
  readonly line: number;
  readonly side: ReviewCommentSide;
  readonly startLine?: number;
  readonly startSide?: ReviewCommentSide;
}

export interface FileGitHubAnchor {
  readonly path: string;
  readonly subjectType: typeof ReviewSubjectTypes.FILE;
}

/** A stored draft anchor in GitHub's line and side vocabulary. */
export type GitHubAnchor = LineGitHubAnchor | FileGitHubAnchor;

/** One held draft as either transport sends it. */
export interface PublishComment {
  readonly anchor: GitHubAnchor;
  readonly body: string;
}

/** What the anchor mapper reads off a stored draft. */
export type PublishableDraft = Pick<ReviewDraftCommentRow, "anchor" | "body">;

/** The session bookkeeping a publish attempt answers to once GitHub has. */
export interface ClaimLedger {
  settle(input: SettleClaimInput): Promise<Result<number, SessionWriteFailure>>;
  release(
    input: ReleaseClaimInput,
  ): Promise<Result<number, SessionWriteFailure>>;
}

/** What an in-doubt check asks GitHub about: `viewerId`'s writes since a claim. */
export interface InDoubtQuery {
  readonly viewerId: bigint;
  /** When the attempt that may have written began. */
  readonly claimedAt: Date;
}

/** In-doubt drafts to look for on GitHub, the first to match winning. */
export interface PostedCommentQuery<
  Draft extends PublishableDraft,
> extends InDoubtQuery {
  readonly drafts: readonly Draft[];
  /** A listed comment in one of these still PENDING is held, never published. */
  readonly viewerReviews: readonly AuthoredReview[];
}

/** The draft GitHub holds a comment for, and that comment. */
export interface PostedCommentMatch<Draft extends PublishableDraft> {
  readonly draft: Draft;
  readonly posted: InlineReviewCommentResult;
}

/** Listed review comments, split by whether a viewer's pending review holds them. */
export interface PartitionedReviewComments {
  readonly published: ListedReviewComment[];
  readonly pending: ListedReviewComment[];
}

/**
 * `draft-in-pending-review`: no draft is published, but one sits unsent in a
 * viewer's pending review, which submitting on GitHub would post.
 */
export type PostedCommentLookupFailure =
  | GitHubDeniedFailure<GitHubCallFailure>
  | { readonly kind: "listing-incomplete" }
  | { readonly kind: "draft-in-pending-review" };

/** `undefined` when GitHub holds a comment for none of the drafts. */
export type PostedCommentLookupResult<Draft extends PublishableDraft> = Result<
  PostedCommentMatch<Draft> | undefined,
  PostedCommentLookupFailure
>;

export type ViewerReviewListResult = Result<
  readonly AuthoredReview[],
  GitHubCallFailure
>;

export type CommentPublishFailure = GitHubDeniedFailure<GitHubCallFailure>;

export type CommentPublishResult = Result<
  InlineReviewCommentResult,
  CommentPublishFailure
>;

/**
 * The viewer's own pending review on GitHub carries comments they have not
 * sent; the route never deletes that for them.
 */
export interface PendingReviewHeldFailure {
  readonly kind: "pending-review-held";
}

/** What GitHub says became of a review whose submit has no clear answer. */
export const ReviewDeliveries = {
  LANDED: "landed",
  PENDING: "pending",
  /** Deleted, so it never landed and never will. */
  GONE: "gone",
  UNKNOWN: "unknown",
} as const;
export type ReviewDelivery =
  | {
      readonly kind: typeof ReviewDeliveries.LANDED;
      readonly delivered: DeliveredReview;
    }
  | { readonly kind: typeof ReviewDeliveries.PENDING }
  | { readonly kind: typeof ReviewDeliveries.GONE }
  | { readonly kind: typeof ReviewDeliveries.UNKNOWN };

/** Nobody knows whether the review landed, or it is still open on GitHub. */
export interface SubmitUnconfirmedFailure {
  readonly kind: "submit-unconfirmed";
}

/**
 * The claim's write deadline passed before a thread or the submit mutation;
 * the pending review was discarded and nothing was published.
 */
export interface PublishExpiredFailure {
  readonly kind: "publish-expired";
}

export type ReviewPublishFailure =
  | GitHubDeniedFailure<GitHubCallFailure>
  | PendingReviewHeldFailure
  | SubmitUnconfirmedFailure
  | PublishExpiredFailure;

export interface ReviewPublishInput {
  readonly reviewerId: bigint;
  recordPending(pending: PendingReview): Promise<boolean>;
  recordDispatch(
    body: string,
    landed: readonly PublishableDraft[],
  ): Promise<boolean>;
  readonly pin: CommentPin;
  readonly outcome: ReviewOutcome;
  readonly body: string | undefined;
  readonly drafts: readonly PublishableDraft[];
  /** No thread or submit leaves after this; see `deriveWriteDeadline`. */
  readonly writeDeadline: Date;
}

export interface PublishedReview {
  readonly reviewId: bigint;
  readonly commentsFolded: number;
  readonly commentsTotal: number;
  readonly finishedOnGitHub?: boolean;
  /** Set when the submit's answer was lost and the review was read back. */
  readonly delivered?: DeliveredReview;
}

export type ReviewPublishResult = Result<PublishedReview, ReviewPublishFailure>;

/** A review this submit opened, and all it may have put there. */
export interface SentReview extends PendingReview {
  readonly prNumber: number;
  /** The inline comments it was sent with; any other is the reviewer's own. */
  readonly comments: readonly PendingReviewComment[];
}

/** A pending review with its threads attached, ready for the submit. */
export interface PreparedSubmit {
  /** The review body with every rejected comment folded in. */
  readonly body: string;
  /** The comments GitHub took as threads. */
  readonly landed: readonly PublishComment[];
}

export type PendingReviewResult = Result<
  PendingReview,
  GitHubCallFailure | PendingReviewHeldFailure
>;

/** One thread mutation on the viewer's retry-off client. */
export type PostThread = (
  input: AddReviewThreadInput,
) => GitHubCall<ReviewThread>;

/** Several threads in one request on the viewer's retry-off client. */
export type PostThreads = (
  inputs: readonly AddReviewThreadInput[],
) => GitHubCall<ReviewThreadOutcomes>;

export interface ThreadPoster {
  readonly postThread: PostThread;
  readonly postThreads: PostThreads;
}

export interface PostThreadsOptions {
  /** No thread leaves once this says so. */
  readonly hasExpired: () => boolean;
  readonly threadsPerRequest: number;
}

export interface LandedThread extends ReviewThread {
  readonly comment: PublishComment;
}

export interface PostedThreads {
  readonly landed: LandedThread[];
  readonly rejected: PublishComment[];
}

export const UnsettledCauses = {
  /** A shared request, or the read that checks it, failed without a reason. */
  UNANSWERED: "unanswered",
  /** GitHub limited a request for several threads, some of which may have landed. */
  RATE_LIMITED: "rate-limited",
  /** The review holds something other than was sent. */
  UNVERIFIED: "unverified",
} as const;
export type UnsettledCause = ValueOf<typeof UnsettledCauses>;

/**
 * What the pending review holds is unknown or wrong, so it cannot be submitted.
 * It is still open on GitHub.
 */
export interface ThreadsUnsettledFailure {
  readonly kind: "threads-unsettled";
  readonly cause: UnsettledCause;
  readonly error: GitHubCallFailure;
  /** Set on a rate limit: when GitHub said to come back. */
  readonly resumeAt?: Date;
}

export type PostThreadsFailure =
  | GitHubCallFailure
  | PublishExpiredFailure
  | ThreadsUnsettledFailure;

/** One pending review's worth of threads: how they are sent, and after what. */
export interface PendingReviewAttempt {
  readonly threadsPerRequest: number;
  /** Another review was deleted before this one. */
  readonly isRestart: boolean;
  /** The submit already waited out one rate limit. */
  readonly hasWaited: boolean;
}

/** What the review was meant to hold, and how it was filled. */
export interface PendingReviewCheck {
  readonly pending: PendingReview;
  readonly attempt: PendingReviewAttempt;
  /** Every comment of the submit, the rejected ones included. */
  readonly comments: readonly PublishComment[];
  readonly landed: readonly LandedThread[];
}

/** A pending review ready for the submit, and what the submit sends. */
export interface SubmittableReview {
  readonly pending: PendingReview;
  readonly prepared: PreparedSubmit;
}
