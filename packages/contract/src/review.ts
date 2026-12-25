// The review submit's wire shapes: what it sends and the receipt it answers.
import type { DiffSide, ReviewOutcome } from "types";

/** `submit-review`. The comments are the drafts the session holds, never sent. */
export interface SubmitReviewBody {
  readonly outcome: ReviewOutcome;
  /** The reviewer's own words; the review also carries a signature line. */
  readonly body?: string;
}

/** What `confirm-review` answers, with 201. */
export interface SubmitReviewResponse {
  readonly reviewId: number;
  /** `commentsFolded > 0`, kept for one release. */
  readonly commentsDegraded: boolean;
  /** Comments GitHub would not anchor, folded into the review body. */
  readonly commentsFolded: number;
  readonly commentsTotal: number;
  /**
   * The reviewer submitted it on GitHub without the body sent here. Its counts
   * cover what GitHub holds, and the other drafts are drafts again.
   */
  readonly finishedOnGitHub?: boolean;
}

export interface PreviewReviewBody extends SubmitReviewBody {
  readonly includeReceipt?: boolean;
  /** The preview confirmed last, when its answer never arrived. */
  readonly unconfirmedPreviewId?: string;
}

export interface ReviewDestination {
  readonly filePath: string;
  readonly body: string;
  readonly side?: DiffSide;
  readonly startSide?: DiffSide;
  readonly startLine?: number;
  readonly endLine?: number;
}

export interface ReviewProjection {
  readonly outcome: ReviewOutcome;
  readonly body: string;
  readonly comments: readonly ReviewDestination[];
}

export interface PreviewReviewResponse extends ReviewProjection {
  readonly previewId: string;
  readonly account: string;
  readonly head: string;
  /** If GitHub refuses anchors, just those blocks move into the body. */
  readonly fallbackBody?: string;
}

export interface ConfirmReviewBody {
  readonly previewId: string;
  /** Asks where an earlier confirmation stands; never sends the review. */
  readonly checkOnly?: boolean;
}

export interface SharedReview extends ReviewProjection {
  readonly reviewId: number;
  readonly account: string;
  readonly head: string;
}

export interface SharedReviewsResponse {
  readonly reviews: readonly SharedReview[];
}

export interface ReviewAttemptResponse {
  readonly previewId: string;
  readonly reviewId?: number;
  readonly confirmed: boolean;
  readonly deliveryUncertain: boolean;
  readonly requiresNewPreview: boolean;
}
