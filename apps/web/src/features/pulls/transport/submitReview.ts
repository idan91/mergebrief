// The submit write. Expected failures are RESULT KINDS the submit flow
// renders: the fail-closed 409, the clean 401 re-login, upstream rejections.
import {
  EXPECTED_VIEWER_HEADER,
  ProductActionIds,
  type ConfirmReviewBody,
  type PreviewReviewBody,
  type SubmitReviewResponse,
} from "contract";
import { z } from "zod/v4";

import {
  SubmitReviewResultKinds,
  type SubmitReviewResult,
  type SubmitReviewResultKind,
} from "@web/features/review/utils";

import {
  type PreviewResult,
  previewReviewSchema,
} from "@web/features/review/publication";
import { ApiErrorCodes } from "../../../data/apiFetch";
import { readFailureKind, request } from "../../../data/request";
import type { WriteKindTable } from "../../../data/request/types";

type SubmitFailureKind = Exclude<
  SubmitReviewResultKind,
  typeof SubmitReviewResultKinds.SUBMITTED
>;

type SubmittedReview = Extract<
  SubmitReviewResult,
  { kind: typeof SubmitReviewResultKinds.SUBMITTED }
>;

// The orphaned anchor is its own refusal. A frozen session (pr-changed, what a
// codeless 409 synthesizes to) and a fail-closed unknown commit (pr-rewritten)
// both mean the read went stale. A 413 is deterministic: edit, never retry
// as-is. A 5xx that names no cause and a malformed 2xx mean the API may still
// post the review: only checking the same preview again settles it.
const SubmitKinds: WriteKindTable<SubmitFailureKind> = {
  [ApiErrorCodes.REVIEW_DISPATCH_DISABLED]: SubmitReviewResultKinds.DISABLED,
  [ApiErrorCodes.GITHUB_PERMISSION]: SubmitReviewResultKinds.GITHUB_PERMISSION,
  [ApiErrorCodes.NO_REPO_WRITE_ACCESS]: SubmitReviewResultKinds.NO_WRITE_ACCESS,
  [ApiErrorCodes.NOT_FOUND]: SubmitReviewResultKinds.NOT_FOUND,
  [ApiErrorCodes.INVALID_REQUEST]: SubmitReviewResultKinds.INVALID,
  [ApiErrorCodes.ATTACHMENT_UNSUPPORTED_TYPE]: SubmitReviewResultKinds.INVALID,
  [ApiErrorCodes.REQUEST_TOO_LARGE]: SubmitReviewResultKinds.INVALID,
  [ApiErrorCodes.DRAFT_ANCHOR_ORPHANED]: SubmitReviewResultKinds.ORPHANED_DRAFT,
  [ApiErrorCodes.DRAFT_PUBLISH_PENDING]:
    SubmitReviewResultKinds.PUBLISH_PENDING,
  [ApiErrorCodes.DRAFT_PUBLISH_IN_DOUBT]:
    SubmitReviewResultKinds.PUBLISH_IN_DOUBT,
  [ApiErrorCodes.PENDING_REVIEW_HELD]:
    SubmitReviewResultKinds.PENDING_REVIEW_HELD,
  [ApiErrorCodes.REVIEW_NOT_DELIVERED]: SubmitReviewResultKinds.NOT_DELIVERED,
  [ApiErrorCodes.REVIEW_PREVIEW_EXPIRED]:
    SubmitReviewResultKinds.PREVIEW_EXPIRED,
  [ApiErrorCodes.REVIEW_ALREADY_DELIVERED]:
    SubmitReviewResultKinds.ALREADY_DELIVERED,
  [ApiErrorCodes.REVIEW_DELIVERY_UNCONFIRMED]:
    SubmitReviewResultKinds.DELIVERY_UNCONFIRMED,
  [ApiErrorCodes.PR_CHANGED_SINCE_READ]: SubmitReviewResultKinds.REWRITTEN,
  [ApiErrorCodes.PR_REWRITTEN_SINCE_READ]: SubmitReviewResultKinds.REWRITTEN,
  [ApiErrorCodes.MALFORMED]: SubmitReviewResultKinds.INDETERMINATE,
  [ApiErrorCodes.INTERNAL_ERROR]: SubmitReviewResultKinds.INDETERMINATE,
  fallback: SubmitReviewResultKinds.UPSTREAM,
};

/** The receipt's counts; `commentsDegraded` is left for the CLI. */
export const submittedReviewSchema = z
  .object({
    reviewId: z.number(),
    commentsFolded: z.number(),
    commentsTotal: z.number(),
    finishedOnGitHub: z.boolean().exactOptional(),
  })
  .transform(
    (receipt) =>
      ({
        kind: SubmitReviewResultKinds.SUBMITTED,
        ...receipt,
      }) satisfies SubmittedReview,
  ) satisfies z.ZodType<
  SubmittedReview,
  Omit<SubmitReviewResponse, "commentsDegraded">
>;

/**
 * The write NAMES its Brief, exactly as the session read did: resolving "the
 * newest Brief" would submit a stale tab against a revision it has never seen.
 */
export async function submitReview(
  repoId: string,
  prNumber: number,
  span: { base: string; head: string; viewerId: string | undefined },
  body: ConfirmReviewBody,
): Promise<SubmitReviewResult> {
  try {
    return await request(
      ProductActionIds.CONFIRM_REVIEW,
      {
        params: { repoId, prNumber },
        headers: { [EXPECTED_VIEWER_HEADER]: span.viewerId ?? "" },
        query: { base: span.base, head: span.head },
        body,
      },
      submittedReviewSchema,
    );
  } catch (error) {
    return { kind: readFailureKind(error, SubmitKinds) };
  }
}

export async function previewReview(
  repoId: string,
  prNumber: number,
  span: { base: string; head: string; viewerId: string | undefined },
  body: PreviewReviewBody,
): Promise<PreviewResult> {
  try {
    const value = await request(
      ProductActionIds.PREVIEW_REVIEW,
      {
        params: { repoId, prNumber },
        headers: { [EXPECTED_VIEWER_HEADER]: span.viewerId ?? "" },
        query: { base: span.base, head: span.head },
        body,
      },
      previewReviewSchema,
    );
    const mismatched =
      value.head !== span.head || value.outcome !== body.outcome;
    if (mismatched) {
      return { ok: false, error: { kind: SubmitReviewResultKinds.REWRITTEN } };
    }
    return { ok: true, value };
  } catch (error) {
    return { ok: false, error: { kind: readFailureKind(error, SubmitKinds) } };
  }
}
