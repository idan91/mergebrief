import type { TranslationKey } from "i18n";
import {
  SubmitReviewResultKinds,
  type SubmitReviewResultKind,
} from "../utils/types";

type FailureKind = Exclude<
  SubmitReviewResultKind,
  typeof SubmitReviewResultKinds.SUBMITTED
>;
export const CONFIRM_FAILURE_KEYS = {
  [SubmitReviewResultKinds.INVALID]: "review.submitResult.invalid",
  [SubmitReviewResultKinds.UNAUTHORIZED]: "review.submitResult.unauthorized",
  [SubmitReviewResultKinds.NOT_FOUND]: "review.submitResult.notFound",
  [SubmitReviewResultKinds.GITHUB_PERMISSION]:
    "review.submitResult.githubPermission",
  [SubmitReviewResultKinds.NO_WRITE_ACCESS]:
    "pulls.briefError.no-repo-write-access",
  [SubmitReviewResultKinds.ORPHANED_DRAFT]: "review.submitResult.orphanedDraft",
  [SubmitReviewResultKinds.REWRITTEN]: "review.submitResult.rewritten",
  [SubmitReviewResultKinds.PENDING_REVIEW_HELD]:
    "review.submitResult.pendingReviewHeld",
  [SubmitReviewResultKinds.PUBLISH_PENDING]:
    "review.submitResult.publishPending",
  [SubmitReviewResultKinds.PUBLISH_IN_DOUBT]:
    "review.submitResult.publishInDoubt",
  [SubmitReviewResultKinds.DISABLED]:
    "pulls.briefError.review-dispatch-disabled",
  [SubmitReviewResultKinds.UPSTREAM]: "review.submitResult.upstream",
  [SubmitReviewResultKinds.INDETERMINATE]: "review.submitResult.indeterminate",
  [SubmitReviewResultKinds.DELIVERY_UNCONFIRMED]:
    "review.submitResult.indeterminate",
  [SubmitReviewResultKinds.NOT_DELIVERED]:
    "pulls.briefError.review-not-delivered",
  [SubmitReviewResultKinds.PREVIEW_EXPIRED]:
    "pulls.briefError.review-preview-expired",
  [SubmitReviewResultKinds.ALREADY_DELIVERED]:
    "pulls.briefError.review-already-delivered",
} as const satisfies Record<FailureKind, TranslationKey>;

export const PREVIEW_FAILURE_KEYS = {
  ...CONFIRM_FAILURE_KEYS,
  [SubmitReviewResultKinds.UPSTREAM]: "review.submit.previewFailed",
  [SubmitReviewResultKinds.INDETERMINATE]: "review.submit.previewFailed",
  [SubmitReviewResultKinds.DELIVERY_UNCONFIRMED]:
    "pulls.briefError.review-delivery-unconfirmed",
} as const satisfies Record<FailureKind, TranslationKey>;
