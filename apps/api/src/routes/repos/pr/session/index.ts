// The Review Session routes, the reviewer's private work on one Brief.
//
// Each write NAMES its Brief, since resolving "the newest Brief" would redirect
// a stale tab into a session it has never seen. Each binds through the session
// write seam, so whichever lands first creates the session and copies the
// carried work in one transaction. A frozen session refuses every write, and
// `checkNamedReviewer` keeps a tab of one account out of another's session.
import {
  ProductActionIds,
  ProductQueryIds,
  type CreateDraftCommentResponse,
  type RiskWriteResponse,
  type SetReviewOutcomeResponse,
} from "contract";
import type { Context, Handler } from "hono";
import { HttpStatuses } from "types/http";
import type { z } from "zod/v4";
import type {
  PullRequestAccess,
  PullRequestEnv,
} from "../../../../access/types";
import {
  productRouter,
  type ProductRouter,
} from "../../../../product-operations/product-router";
import { NO_STORE } from "../../../../response-headers";
import { BadRequest } from "../../../../shared-errors/api-error";
import type { AuthRouteDeps } from "../../../auth/session/types";
import { rowIdSchema } from "../../../wire-bounds";
import type { ExplanationContext } from "../explanation/types";
import { addressRisk } from "./address-risk";
import { createDraftComment } from "./create-draft-comment";
import { deleteDraftComment } from "./delete-draft-comment";
import { dismissRisk } from "./dismiss-risk";
import { shapeDraftAnchor, shapeNewDraft } from "./logic/draft-write";
import { throwSessionFailure } from "./logic/wire-failures";
import { checkNamedReviewer, parseSpanQuery } from "./logic/write-seam";
import { markChunkRead } from "./mark-chunk-read";
import { markChunkUnread } from "./mark-chunk-unread";
import { readSavedItems, setSavedItem, clearSavedItem } from "./saved-items";
import { readReviewSession } from "./read-review-session";
import { reanchorDraftComment } from "./reanchor-draft-comment";
import { reclassifyGroup } from "./reclassify-group";
import { reopenRisk } from "./reopen-risk";
import {
  addressSchema,
  anchorSchema,
  briefLocalIdSchema,
  categorySchema,
  createDraftSchema,
  dismissSchema,
  draftBodySchema,
  outcomeSchema,
  reopenSchema,
} from "./schemas";
import { setReviewOutcome } from "./set-review-outcome";
import type {
  SessionRequest,
  SessionRequestResult,
  SessionStoreDeps,
} from "./types";
import { updateDraftComment } from "./update-draft-comment";

const POLICY = {
  browserSessionOnly: false,
  requiresOperator: false,
  requiresPushAccess: false,
  requiresInstallation: false,
  requiresStoredPullRequest: true,
} as const;

const BROWSER_POLICY = { ...POLICY, browserSessionOnly: true } as const;

/** The request body, or `undefined` when it is not JSON at all. */
async function readJsonBody(c: Context<PullRequestEnv>) {
  return c.req.json().catch(() => undefined);
}

function buildStoreDeps(
  deps: AuthRouteDeps,
  c: Context<PullRequestEnv>,
): SessionStoreDeps {
  return { handle: deps.handle, log: c.get("logger") };
}

function createReadSessionHandler(
  deps: AuthRouteDeps,
): Handler<PullRequestEnv> {
  return async (c) => {
    const span = parseSpanQuery(c);
    if (span === undefined) {
      throw new BadRequest();
    }

    const access = c.get("pullRequestAccess");
    const read = await readReviewSession(buildStoreDeps(deps, c), access, {
      span,
    });
    if (!read.ok) {
      throwSessionFailure(read.error);
    }

    return c.json(read.value, HttpStatuses.OK, NO_STORE);
  };
}

function createDraftCommentHandler(
  deps: AuthRouteDeps,
): Handler<PullRequestEnv> {
  return async (c) => {
    const parsed = createDraftSchema.safeParse(await readJsonBody(c));
    const span = parseSpanQuery(c);
    if (!parsed.success || span === undefined) {
      throw new BadRequest();
    }

    const access = c.get("pullRequestAccess");
    const added = await createDraftComment(buildStoreDeps(deps, c), access, {
      span,
      draft: shapeNewDraft(parsed.data),
    });
    if (!added.ok) {
      throwSessionFailure(added.error);
    }

    const body: CreateDraftCommentResponse = {
      draftId: String(added.value.id),
    };
    return c.json(body, HttpStatuses.CREATED, NO_STORE);
  };
}

function createUpdateDraftHandler(
  deps: AuthRouteDeps,
): Handler<PullRequestEnv> {
  return async (c) => {
    const draftId = rowIdSchema.safeParse(c.req.param("draftId"));
    const parsed = draftBodySchema.safeParse(await readJsonBody(c));
    const span = parseSpanQuery(c);
    if (!draftId.success || !parsed.success || span === undefined) {
      throw new BadRequest();
    }

    const access = c.get("pullRequestAccess");
    const edited = await updateDraftComment(buildStoreDeps(deps, c), access, {
      span,
      draftId: draftId.data,
      body: parsed.data.body,
    });
    if (!edited.ok) {
      throwSessionFailure(edited.error);
    }

    return c.body(null, HttpStatuses.NO_CONTENT, NO_STORE);
  };
}

function createReanchorDraftHandler(
  deps: AuthRouteDeps,
): Handler<PullRequestEnv> {
  return async (c) => {
    const draftId = rowIdSchema.safeParse(c.req.param("draftId"));
    const parsed = anchorSchema.safeParse(await readJsonBody(c));
    const span = parseSpanQuery(c);
    if (!draftId.success || !parsed.success || span === undefined) {
      throw new BadRequest();
    }

    const access = c.get("pullRequestAccess");
    const moved = await reanchorDraftComment(buildStoreDeps(deps, c), access, {
      span,
      draftId: draftId.data,
      anchor: shapeDraftAnchor(parsed.data),
    });
    if (!moved.ok) {
      throwSessionFailure(moved.error);
    }

    return c.body(null, HttpStatuses.NO_CONTENT, NO_STORE);
  };
}

function createDeleteDraftHandler(
  deps: AuthRouteDeps,
): Handler<PullRequestEnv> {
  return async (c) => {
    const draftId = rowIdSchema.safeParse(c.req.param("draftId"));
    const span = parseSpanQuery(c);
    if (!draftId.success || span === undefined) {
      throw new BadRequest();
    }

    const access = c.get("pullRequestAccess");
    const deleted = await deleteDraftComment(buildStoreDeps(deps, c), access, {
      span,
      draftId: draftId.data,
    });
    if (!deleted.ok) {
      throwSessionFailure(deleted.error);
    }

    return c.body(null, HttpStatuses.NO_CONTENT, NO_STORE);
  };
}

type MarkChunk = typeof markChunkRead | typeof markChunkUnread;

function createMarkChunkHandler(
  deps: AuthRouteDeps,
  markChunk: MarkChunk,
): Handler<PullRequestEnv> {
  return async (c) => {
    const chunkId = briefLocalIdSchema.safeParse(c.req.param("chunkId"));
    const span = parseSpanQuery(c);
    const malformedRequest = !chunkId.success || span === undefined;
    if (malformedRequest) {
      throw new BadRequest();
    }

    const access = c.get("pullRequestAccess");
    const written = await markChunk(buildStoreDeps(deps, c), access, {
      span,
      chunkId: chunkId.data,
    });
    if (!written.ok) {
      throwSessionFailure(written.error);
    }

    return c.body(null, HttpStatuses.NO_CONTENT, NO_STORE);
  };
}

function createReclassifyGroupHandler(
  deps: AuthRouteDeps,
): Handler<PullRequestEnv> {
  return async (c) => {
    const groupId = briefLocalIdSchema.safeParse(c.req.param("groupId"));
    const parsed = categorySchema.safeParse(await readJsonBody(c));
    const span = parseSpanQuery(c);
    if (!groupId.success || !parsed.success || span === undefined) {
      throw new BadRequest();
    }

    const access = c.get("pullRequestAccess");
    const reclassification = {
      changeGroupId: groupId.data,
      category: parsed.data.category,
    };
    const written = await reclassifyGroup(buildStoreDeps(deps, c), access, {
      span,
      reclassification,
    });
    if (!written.ok) {
      throwSessionFailure(written.error);
    }

    return c.body(null, HttpStatuses.NO_CONTENT, NO_STORE);
  };
}

type RiskOperation<Body> = (
  deps: SessionStoreDeps,
  access: PullRequestAccess,
  request: SessionRequest & Body,
) => Promise<SessionRequestResult<number>>;

function createRiskHandler<Body extends object>(
  deps: AuthRouteDeps,
  bodySchema: z.ZodType<Body>,
  writeRisk: RiskOperation<Body>,
): Handler<PullRequestEnv> {
  return async (c) => {
    const parsed = bodySchema.safeParse(await readJsonBody(c));
    const span = parseSpanQuery(c);
    if (!parsed.success || span === undefined) {
      throw new BadRequest();
    }

    const access = c.get("pullRequestAccess");
    const written = await writeRisk(buildStoreDeps(deps, c), access, {
      ...parsed.data,
      span,
    });
    if (!written.ok) {
      throwSessionFailure(written.error);
    }

    const body: RiskWriteResponse = { count: written.value };
    return c.json(body, HttpStatuses.OK, NO_STORE);
  };
}

function createSetOutcomeHandler(deps: AuthRouteDeps): Handler<PullRequestEnv> {
  return async (c) => {
    const parsed = outcomeSchema.safeParse(await readJsonBody(c));
    const span = parseSpanQuery(c);
    if (!parsed.success || span === undefined) {
      throw new BadRequest();
    }

    const access = c.get("pullRequestAccess");
    const written = await setReviewOutcome(buildStoreDeps(deps, c), access, {
      span,
      outcome: parsed.data.outcome,
    });
    if (!written.ok) {
      throwSessionFailure(written.error);
    }

    // Read back off the row, not the request: the picker is server-
    // authoritative, and a new session starts at `comment` regardless.
    const body: SetReviewOutcomeResponse = {
      outcome: written.value.reviewOutcome,
    };
    return c.json(body, HttpStatuses.OK, NO_STORE);
  };
}

export function sessionRoutes(
  deps: AuthRouteDeps,
  explanation: ExplanationContext,
): ProductRouter<PullRequestEnv> {
  const app = productRouter<PullRequestEnv>();

  app.query(
    { ...POLICY, id: ProductQueryIds.READ_SAVED_ITEMS },
    "/saved-items",
    readSavedItems(deps),
  );
  app.query(
    { ...POLICY, id: ProductQueryIds.READ_REVIEW_SESSION },
    "/",
    checkNamedReviewer,
    createReadSessionHandler(deps),
  );
  app.action(
    { ...POLICY, id: ProductActionIds.CREATE_DRAFT_COMMENT },
    "/comments",
    checkNamedReviewer,
    createDraftCommentHandler(deps),
  );
  app.action(
    { ...POLICY, id: ProductActionIds.UPDATE_DRAFT_COMMENT },
    "/comments/:draftId",
    checkNamedReviewer,
    createUpdateDraftHandler(deps),
  );
  app.action(
    { ...BROWSER_POLICY, id: ProductActionIds.REANCHOR_DRAFT_COMMENT },
    "/comments/:draftId/anchor",
    checkNamedReviewer,
    createReanchorDraftHandler(deps),
  );
  app.action(
    { ...BROWSER_POLICY, id: ProductActionIds.DELETE_DRAFT_COMMENT },
    "/comments/:draftId",
    checkNamedReviewer,
    createDeleteDraftHandler(deps),
  );
  app.action(
    { ...POLICY, id: ProductActionIds.MARK_CHUNK_READ },
    "/chunks/:chunkId/read",
    checkNamedReviewer,
    createMarkChunkHandler(deps, markChunkRead),
  );
  app.action(
    { ...POLICY, id: ProductActionIds.MARK_CHUNK_UNREAD },
    "/chunks/:chunkId/unread",
    checkNamedReviewer,
    createMarkChunkHandler(deps, markChunkUnread),
  );
  app.action(
    { ...POLICY, id: ProductActionIds.RECLASSIFY_GROUP },
    "/groups/:groupId/classification",
    checkNamedReviewer,
    createReclassifyGroupHandler(deps),
  );
  // Three operations, not one with a mode: each payload records a different judgment.
  app.action(
    { ...BROWSER_POLICY, id: ProductActionIds.DISMISS_RISK },
    "/risks/dismiss",
    checkNamedReviewer,
    createRiskHandler(deps, dismissSchema, dismissRisk),
  );
  app.action(
    { ...BROWSER_POLICY, id: ProductActionIds.ADDRESS_RISK },
    "/risks/address",
    checkNamedReviewer,
    createRiskHandler(deps, addressSchema, addressRisk),
  );
  app.action(
    { ...BROWSER_POLICY, id: ProductActionIds.REOPEN_RISK },
    "/risks/reopen",
    checkNamedReviewer,
    createRiskHandler(deps, reopenSchema, reopenRisk),
  );
  app.action(
    { ...POLICY, id: ProductActionIds.SET_SAVED_ITEM },
    "/saved-items/:id",
    setSavedItem(deps, explanation),
  );
  app.action(
    { ...POLICY, id: ProductActionIds.CLEAR_SAVED_ITEM },
    "/saved-items/:id",
    clearSavedItem(deps),
  );
  app.action(
    { ...POLICY, id: ProductActionIds.SET_REVIEW_OUTCOME },
    "/outcome",
    checkNamedReviewer,
    createSetOutcomeHandler(deps),
  );

  return app;
}
