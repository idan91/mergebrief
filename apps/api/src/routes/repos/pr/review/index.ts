// POST /api/repos/:repoId/pulls/:prNumber/review submits ONE grouped formal
// review with the VIEWER's token, carrying the drafts the session holds and
// pinned to the head of the Brief the request names. Deliberately NOT here:
// the checkpoint write. The `pull_request_review` webhook, including the
// echo of this very submit, is the ONLY checkpoint writer.
import {
  ProductActionIds,
  type PreviewReviewResponse,
  type SubmitReviewResponse,
} from "contract";
import type { Context, Handler } from "hono";
import { createReviewAttempts, type ReviewAttemptKey } from "persistence";
import { HttpStatuses, ReviewOutcomes } from "types";
import { FailureKinds } from "../../../../shared-errors/failures";
import type { PullRequestEnv } from "../../../../access/types";
import { stampAuditTarget } from "../../../../product-operations/audit";
import {
  productRouter,
  type ProductRouter,
} from "../../../../product-operations/product-router";
import { BadRequest, NotFound } from "../../../../shared-errors/api-error";
import type { AuthRouteDeps } from "../../../auth/session/types";
import { commitShaSchema } from "../../../wire-bounds";
import { projectReview } from "./logic/projection";
import { findSessionTarget } from "../session/logic/brief-target";
import {
  parseSpanQuery,
  checkReviewer,
  resolveSessionWrite,
} from "../session/logic/write-seam";
import { throwSubmitFailure } from "./logic/wire-failures";
import { submitBodySchema } from "./schemas";
import { submitReview } from "./submit-review";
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
  checkReviewer(c);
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

function createSubmitReviewHandler(
  deps: AuthRouteDeps,
  evictConversation: EvictConversation,
): Handler<PullRequestEnv> {
  return async (c) => {
    const json: unknown = await c.req.json().catch(() => undefined);
    const parsed = submitBodySchema.safeParse(json);
    if (!parsed.success) {
      throw new BadRequest();
    }
    const session = await resolveSessionWrite(deps, c);
    const commitId = commitShaSchema.safeParse(session.head);
    if (!commitId.success) {
      throw new BadRequest();
    }

    const access = c.get("pullRequestAccess");
    const submitted = await submitReview(c.get("logger"), access, {
      session,
      outcome: parsed.data.outcome,
      body: parsed.data.body,
      commitId: commitId.data,
    });
    if (!submitted.ok) {
      throwSubmitFailure(submitted.error, access.footing);
    }

    // The review is live on GitHub: nothing past this line may reach the
    // error path, which would invite a retry that posts it twice.
    stampAuditTarget(c, "pull_request", access.row.id);
    evictConversation(access.rowScope, access.repoId, access.prNumber);
    const { reviewId, commentsFolded, commentsTotal } = submitted.value;
    // `commentsDegraded` stays one release for the CLI receipt; the counts
    // are what the web copy reads.
    const body: SubmitReviewResponse = {
      reviewId: Number(reviewId),
      commentsDegraded: commentsFolded > 0,
      commentsFolded,
      commentsTotal,
    };
    return c.json(body, HttpStatuses.CREATED, NO_STORE);
  };
}

export function reviewSubmitRoute(
  deps: AuthRouteDeps,
  evictConversation: EvictConversation,
): ProductRouter<PullRequestEnv> {
  const app = productRouter<PullRequestEnv>();
  app.action(
    {
      id: ProductActionIds.SUBMIT_REVIEW,
      browserSessionOnly: false,
      requiresOperator: false,
      requiresPushAccess: false,
      requiresInstallation: false,
      requiresStoredPullRequest: true,
    },
    "/",
    createSubmitReviewHandler(deps, evictConversation),
  );
  app.action(
    { ...POLICY, id: ProductActionIds.PREVIEW_REVIEW },
    "/preview",
    async (c) => {
      const json: unknown = await c.req.json().catch(() => undefined);
      const parsed = submitBodySchema.safeParse(json);
      if (!parsed.success) {
        throw new BadRequest();
      }
      const { access, key, span, attempts } = await resolveTarget(deps, c);
      const self =
        access.row.authorLogin?.toLowerCase() === key.account.toLowerCase();
      if (self && parsed.data.outcome !== ReviewOutcomes.COMMENT) {
        throw new BadRequest();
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
  return app;
}
