import type {
  RepoId,
  ScopeContext,
  ReviewAttempts,
  ReviewAttemptKey,
} from "persistence";

import type { Result } from "types/utils";
import type { PublishedReview, ReviewPublishFailure } from "../publish/types";
import type { BriefSpan } from "../session/schemas";
import type { SessionWriteFailure } from "../session/types";

export type EvictConversation = (
  ctx: ScopeContext,
  repoId: RepoId,
  prNumber: number,
) => void;

/** A held draft lost its place; posting it would land on unrelated lines. */
export interface DraftAnchorOrphanedFailure {
  readonly kind: "draft-anchor-orphaned";
}

/**
 * A deterministic refusal the FE mirrors: a neutral review with nothing to
 * say, or drafts whose worst-case fold would pass GitHub's body cap.
 */
export interface SubmitInvalidFailure {
  readonly kind: "submit-invalid";
}

/** `github-denied` at `resolve` is the fresh repo read, else a review call. */
export type SubmitReviewFailure =
  | SessionWriteFailure
  | DraftAnchorOrphanedFailure
  | SubmitInvalidFailure
  | { readonly kind: "review-stale" }
  /** The review never reached GitHub; its drafts are free for a new preview. */
  | { readonly kind: "review-not-delivered" }
  /** The preview ran out of time, or the review changed after it was made. */
  | { readonly kind: "review-preview-expired" }
  /** An earlier review reached GitHub after its answer was lost. */
  | { readonly kind: "review-already-delivered" }
  | ReviewPublishFailure;

export type SubmitReviewResult = Result<PublishedReview, SubmitReviewFailure>;

/** One reviewer's attempts on the Brief they are reviewing. */
export interface ReviewerAttempts {
  readonly attempts: ReviewAttempts;
  readonly key: ReviewAttemptKey;
}

export type SettleReviewsResult = Result<void, SubmitReviewFailure>;

export interface SubmitReviewRequest extends ReviewerAttempts {
  readonly span: BriefSpan;
  readonly previewId: string;
  /** Asks where an earlier confirmation stands; never sends the review. */
  readonly checkOnly: boolean;
}
