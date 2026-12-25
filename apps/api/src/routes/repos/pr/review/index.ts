import {
  ApiErrorCodes,
  ProductActionIds,
  ProductQueryIds,
  type ReviewAttemptResponse,
  type SharedReviewsResponse,
  type SubmitReviewResponse,
  type PreviewReviewResponse,
} from "contract";
import type { Context } from "hono";
import { createReviewAttempts, type ReviewAttemptKey } from "persistence";
import { HttpStatuses, ReviewOutcomes, type Mutable } from "types";
import type { PullRequestEnv } from "../../../../access/types";
import { stampAuditTarget } from "../../../../product-operations/audit";
import {
  productRouter,
  type ProductRouter,
} from "../../../../product-operations/product-router";
import {
  BadRequest,
  Conflict,
  NotFound,
} from "../../../../shared-errors/api-error";
import { resolveGitHubDenialError } from "../../../../shared-errors/github-denial";
import { DenialPostures } from "../../../../shared-errors/github-denial/types";
import { FailureKinds } from "../../../../shared-errors/failures";
import type { AuthRouteDeps } from "../../../auth/session/types";
import { commitShaSchema } from "../../../wire-bounds";
import { findSessionTarget } from "../session/logic/brief-target";
import { parseSpanQuery, checkReviewer } from "../session/logic/write-seam";
import { projectReview } from "./logic/projection";
import { throwSubmitFailure } from "./logic/wire-failures";
import { settleSentReviews, submitReview } from "./submit-review";
import {
  sharedCommentsSchema,
  confirmBodySchema,
  submitBodySchema,
} from "./schemas";
import type { EvictConversation } from "./types";

const NO_STORE = { "cache-control": "no-store" } as const;
const POLICY = {
  browserSessionOnly: false,
  requiresOperator: false,
  requiresPushAccess: false,
  requiresInstallation: false,
  requiresStoredPullRequest: true,
} as const;

async function resolveTarget(deps: AuthRouteDeps, c: Context<PullRequestEnv>) {
  const access = c.get("pullRequestAccess");
  const span = parseSpanQuery(c);
  if (
    !span ||
    !commitShaSchema.safeParse(span.head).success ||
    !commitShaSchema.safeParse(span.base).success
  ) {
    throw new BadRequest();
  }
  const target = await findSessionTarget(deps.handle, access, span);
  if (!target) {
    throw new NotFound();
  }
  const { reviewerLogin, reviewerId } = access.session;
  const key: ReviewAttemptKey = {
    briefId: target.briefId,
    reviewerId,
    account: reviewerLogin ?? String(reviewerId),
  };
  return {
    access,
    key,
    span,
    attempts: createReviewAttempts(deps.handle, access.rowScope),
  };
}

export function reviewSubmitRoute(
  deps: AuthRouteDeps,
  evictConversation: EvictConversation,
): ProductRouter<PullRequestEnv> {
  const app = productRouter<PullRequestEnv>();
  app.action(
    { ...POLICY, id: ProductActionIds.SUBMIT_REVIEW },
    "/review",
    (c) => {
      c.header(
        "Link",
        '<review/preview>; rel="successor-version"; title="Update your client to preview and confirm this review"',
      );
      throw new Conflict(ApiErrorCodes.PR_CHANGED_SINCE_READ);
    },
  );
  app.action(
    { ...POLICY, id: ProductActionIds.PREVIEW_REVIEW },
    "/review/preview",
    async (c) => {
      const json: unknown = await c.req.json().catch(() => undefined);
      const parsed = submitBodySchema.safeParse(json);
      if (!parsed.success) {
        throw new BadRequest();
      }
      checkReviewer(c);
      const { access, key, span, attempts } = await resolveTarget(deps, c);
      const self =
        access.row.authorLogin?.toLowerCase() === key.account.toLowerCase();
      if (self && parsed.data.outcome !== ReviewOutcomes.COMMENT) {
        throw new BadRequest();
      }
      const settled = await settleSentReviews(
        c.get("logger"),
        access,
        { key, attempts },
        parsed.data.unconfirmedPreviewId,
      );
      if (!settled.ok) {
        if (settled.error.kind === "review-already-delivered") {
          evictConversation(access.rowScope, access.repoId, access.prNumber);
        }
        throwSubmitFailure(settled.error, access.footing);
      }
      const saved = await attempts.preview(
        key,
        (state) => projectReview(parsed.data, state),
        parsed.data.includeReceipt,
      );
      if (!saved.ok) {
        const error = saved.error;
        if ("kind" in error) {
          throwSubmitFailure(error, access.footing);
        }
        throwSubmitFailure(
          { kind: FailureKinds.SESSION_REJECTED, error },
          access.footing,
        );
      }
      stampAuditTarget(c, "pull_request", access.row.id);
      const { previewId, content } = saved.value;
      const body: PreviewReviewResponse = {
        previewId,
        account: key.account,
        head: span.head,
        ...content,
      };
      return c.json(body, HttpStatuses.OK, NO_STORE);
    },
  );
  app.action(
    { ...POLICY, id: ProductActionIds.CONFIRM_REVIEW },
    "/review/confirm",
    async (c) => {
      const json: unknown = await c.req.json().catch(() => undefined);
      const parsed = confirmBodySchema.safeParse(json);
      if (!parsed.success) {
        throw new BadRequest();
      }
      checkReviewer(c);
      const { access, key, span, attempts } = await resolveTarget(deps, c);
      const { previewId, checkOnly = false } = parsed.data;
      if (deps.reviewDispatchEnabled === false) {
        const progress = await attempts.progress(key, previewId);
        const sent = progress?.confirmed || progress?.deliveryUncertain;
        if (!sent) {
          throw new Conflict(ApiErrorCodes.REVIEW_DISPATCH_DISABLED);
        }
      }
      const result = await submitReview(c.get("logger"), access, {
        key,
        span,
        attempts,
        previewId,
        checkOnly,
      });
      if (!result.ok) {
        throwSubmitFailure(result.error, access.footing);
      }
      stampAuditTarget(c, "pull_request", access.row.id);
      evictConversation(access.rowScope, access.repoId, access.prNumber);
      const { reviewId, commentsTotal, commentsFolded, finishedOnGitHub } =
        result.value;
      const body: Mutable<SubmitReviewResponse> = {
        reviewId: Number(reviewId),
        commentsFolded,
        commentsTotal,
        commentsDegraded: commentsFolded > 0,
      };
      if (finishedOnGitHub) {
        body.finishedOnGitHub = true;
      }
      return c.json(body, HttpStatuses.CREATED, NO_STORE);
    },
  );
  app.query(
    { ...POLICY, id: ProductQueryIds.READ_REVIEW_ATTEMPT },
    "/review/attempts/:id",
    async (c) => {
      const parsed = confirmBodySchema.safeParse({
        previewId: c.req.param("id"),
      });
      if (!parsed.success) {
        throw new BadRequest();
      }
      checkReviewer(c);
      const { key, attempts } = await resolveTarget(deps, c);
      const { previewId } = parsed.data;
      const progress = await attempts.progress(key, previewId);
      if (!progress) {
        throw new NotFound();
      }
      const { confirmed, requiresNewPreview, deliveryUncertain, reviewId } =
        progress;
      const response: Mutable<ReviewAttemptResponse> = {
        previewId,
        confirmed,
        requiresNewPreview,
        deliveryUncertain,
      };
      if (reviewId !== null) {
        response.reviewId = Number(reviewId);
      }
      return c.json(response, HttpStatuses.OK, NO_STORE);
    },
  );
  app.query(
    { ...POLICY, id: ProductQueryIds.READ_SHARED_REVIEWS },
    "/reviews/shared",
    async (c) => {
      const { key, attempts, span, access } = await resolveTarget(deps, c);
      const verified = c.get("viewerRepoVerified");
      if (verified === false) {
        throw new NotFound();
      }
      if (verified === undefined) {
        const fresh = await access.github.fetchRepositoryById(access.repoId);
        if (!fresh.ok) {
          throw resolveGitHubDenialError(fresh.error, DenialPostures.COLLAPSE);
        }
      }
      const shared = await attempts.shared(key.briefId);
      const reviews = shared.flatMap((row) => {
        if (row.reviewId === null || row.comments === null) {
          return [];
        }
        const parsed = sharedCommentsSchema.safeParse(JSON.parse(row.comments));
        if (!parsed.success) {
          return [];
        }
        return [
          {
            account: row.account,
            head: span.head,
            outcome: row.outcome,
            body: row.body,
            comments: parsed.data,
            reviewId: Number(row.reviewId),
          },
        ];
      });
      const response: SharedReviewsResponse = { reviews };
      return c.json(response, HttpStatuses.OK, NO_STORE);
    },
  );
  return app;
}
