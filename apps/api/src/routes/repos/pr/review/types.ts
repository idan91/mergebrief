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
  | ReviewPublishFailure;

export type SubmitReviewResult = Result<PublishedReview, SubmitReviewFailure>;

export interface SubmitReviewRequest {
  readonly attempts: ReviewAttempts;
  readonly key: ReviewAttemptKey;
  readonly span: BriefSpan;
  readonly previewId: string;
}
