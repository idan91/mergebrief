import type { ReviewOutcome, Result } from "types";
import type {
  ReviewSessionView,
  ReviewSessionKey,
  ReviewSessionError,
  DraftClaim,
  PostedDraft,
} from "../review-session";
import type { reviewAttempt } from "../../schema/review-attempt";
import type { BriefRowId } from "../../types";

export interface ReviewAttemptKey extends ReviewSessionKey {
  readonly account: string;
}
export interface ReviewState {
  readonly drafts: ReviewSessionView["carried"]["draftComments"];
  readonly receipt?: {
    read: number;
    chunks: number;
    addressed: number;
    dismissed: number;
    open: number;
  };
}
export interface ReviewContent {
  readonly outcome: ReviewOutcome;
  readonly body: string;
}
export interface ReviewPreview<Content> {
  readonly previewId: string;
  readonly content: Content;
}
export type ReviewAttempt = typeof reviewAttempt.$inferSelect;
export interface ClaimedReview extends ReviewContent {
  readonly claim: DraftClaim;
}
export type ReviewReservation = ClaimedReview | ReviewAttempt;
export interface OpenedReview {
  readonly reviewId: bigint;
  readonly reviewNodeId: string;
  /** Every comment about to be attached, as the JSON a dispatch replaces. */
  readonly comments: string;
}
export interface ReviewDispatch {
  readonly body: string;
  readonly comments: string;
}
/** What GitHub holds of a review found there; no `outcome` once dismissed. */
export interface DeliveredReview {
  readonly outcome?: ReviewOutcome;
  readonly body: string;
  /** The inline comments GitHub holds. */
  readonly posted?: readonly PostedDraft[];
  /** Submitted there without the body sent here, so it holds `posted` alone. */
  readonly finishedOnGitHub?: boolean;
}
export type SharedReviewRecord = Pick<
  ReviewAttempt,
  "account" | "body" | "comments" | "outcome" | "reviewId"
>;
export interface ReviewAttemptProgress {
  readonly confirmed: boolean;
  readonly deliveryUncertain: boolean;
  readonly requiresNewPreview: boolean;
  readonly reviewId: bigint | null;
}
export interface ReviewAttempts {
  /**
   * The reviewer's reviews GitHub may hold unrecorded, on any Brief of this
   * PR: sent ones, and ones whose sender died with the review open. The
   * attempt `unconfirmedPreviewId` names is listed once confirmed too.
   */
  listUnsettled(
    key: ReviewAttemptKey,
    unconfirmedPreviewId?: string,
  ): Promise<ReviewAttempt[]>;
  progress(
    key: ReviewAttemptKey,
    previewId: string,
  ): Promise<ReviewAttemptProgress | undefined>;
  pending(
    key: ReviewAttemptKey,
    claim: string,
    opened: OpenedReview,
  ): Promise<boolean>;
  dispatch(
    key: ReviewAttemptKey,
    claim: string,
    content: ReviewDispatch,
  ): Promise<boolean>;
  /**
   * The sender stopped and its review may still be on GitHub: another request
   * may settle it now, without waiting for the lease. The previewed body was
   * never sent, so `UNSENT_BODY` replaces it.
   */
  leaveOpen(key: ReviewAttemptKey, claim: string): Promise<void>;
  reject(
    key: ReviewAttemptKey,
    claim: string,
    reason: "interrupted" | "unsent",
  ): Promise<void>;
  /**
   * Records a published review. `delivered` replaces what was sent with what
   * GitHub holds. One finished on GitHub frees every draft not in `posted`.
   */
  confirm(
    key: ReviewAttemptKey,
    claim: string,
    reviewId: bigint,
    delivered?: DeliveredReview,
  ): Promise<void>;
  shared(briefId: BriefRowId): Promise<SharedReviewRecord[]>;
  preview<Content extends ReviewContent, Failure>(
    key: ReviewAttemptKey,
    project: (state: ReviewState) => Result<Content, Failure>,
    includeReceipt?: boolean,
  ): Promise<Result<ReviewPreview<Content>, Failure | ReviewSessionError>>;
  /** Claims an open preview, or answers the attempt it became; one its sender abandoned comes back rejected. */
  claim(
    key: ReviewAttemptKey,
    previewId: string,
  ): Promise<Result<ReviewReservation, ReviewSessionError>>;
}
