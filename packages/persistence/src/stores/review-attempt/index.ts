import {
  readBriefSessionFacts,
  type BriefSessionFacts,
} from "brief-core/artifact";
import { countReceipt } from "./receipt";
import { createHash } from "node:crypto";
import {
  and,
  eq,
  desc,
  getTableColumns,
  inArray,
  lt,
  isNotNull,
  or,
} from "drizzle-orm";
import { DraftCommentStatuses } from "types/comments";
import { internal, type AppDatabase, type Tx } from "../../db/handle";
import { brief } from "../../schema/brief";
import { reviewAttempt } from "../../schema/review-attempt";
import { reviewSession } from "../../schema/review-session";
import { pullRequest } from "../../schema/pull-request";
import { ReviewAttemptStatuses, type PullRequestRowId } from "../../types";
import {
  PUBLISH_CLAIM_LEASE_MS,
  createReviewSessionRepository,
  ReviewSessionErrorCodes,
  type ReviewSessionView,
} from "../review-session";
import { resolveScope, ScopeViolationError } from "../scope";
import type { ScopeContext } from "../scope-context";
import { traceStore } from "../trace-store";
import type {
  ReviewAttempt,
  ReviewAttempts,
  ReviewAttemptKey,
  ReviewState,
} from "./types";

const VERSION = 1;
const PREVIEW_TTL_MS = 10 * 60 * 1000;
/** Past this, even a preview confirmed at its last moment has had a full lease. */
const RECOVERY_AFTER_MS = PREVIEW_TTL_MS + PUBLISH_CLAIM_LEASE_MS;
const STALE = {
  ok: false,
  error: {
    code: ReviewSessionErrorCodes.SESSION_FROZEN,
    message: "review preview is stale",
  },
} as const;
const IN_DOUBT = {
  ok: false,
  error: {
    code: ReviewSessionErrorCodes.DRAFT_PUBLISH_IN_DOUBT,
    message: "review delivery is unconfirmed",
  },
} as const;

/** The body of an attempt that stopped before its review had one to send. */
export const UNSENT_BODY = "";

function isLeaseOver(createdAt: Date): boolean {
  return Date.now() >= createdAt.getTime() + RECOVERY_AFTER_MS;
}

/**
 * Whether the sender died with its review open on GitHub. Only then may
 * another request settle that review: until the lease is over, the sender
 * may still be attaching comments to it.
 */
export function isReviewLeftOpen(
  row: Pick<ReviewAttempt, "comments" | "createdAt" | "reviewId" | "status">,
): boolean {
  const opened = row.reviewId !== null && row.comments !== null;
  return (
    row.status === ReviewAttemptStatuses.CLAIMED &&
    opened &&
    isLeaseOver(row.createdAt)
  );
}

function fingerprintSession(view: ReviewSessionView): string {
  const json = JSON.stringify(view, (_key, value: unknown) =>
    typeof value === "bigint" ? String(value) : value,
  );
  return createHash("sha256").update(json).digest("hex");
}

function readState(
  view: ReviewSessionView,
  facts: BriefSessionFacts | undefined,
): ReviewState {
  const work = view.session ?? view.carried;
  const drafts = work.draftComments.filter(
    (draft) => draft.status === DraftCommentStatuses.DRAFT,
  );
  if (facts === undefined) {
    return { drafts };
  }
  const receipt = countReceipt(view, facts);
  return receipt ? { drafts, receipt } : { drafts };
}

export function createReviewAttempts(
  handle: AppDatabase,
  context: ScopeContext,
): ReviewAttempts {
  const db = internal(handle);
  const scope = resolveScope(context);

  function owned(key: ReviewAttemptKey) {
    return and(
      scope.matchesWorld(reviewAttempt.installationId),
      eq(reviewAttempt.briefId, key.briefId),
      eq(reviewAttempt.reviewerId, key.reviewerId),
    );
  }

  /** The reviewer's attempts across every Brief of one PR. */
  function ownedOnPull(key: ReviewAttemptKey, pullId: PullRequestRowId) {
    return and(
      scope.matchesWorld(reviewAttempt.installationId),
      scope.matchesChild(brief.installationId, brief.pullRequestId),
      eq(reviewAttempt.reviewerId, key.reviewerId),
      eq(brief.pullRequestId, pullId),
    );
  }

  // The PR serializes reservations even before a session or a draft exists.
  async function lockTarget(tx: Tx, key: ReviewAttemptKey) {
    const [target] = await tx
      .select({
        pullId: brief.pullRequestId,
        index: brief.headIndex,
      })
      .from(brief)
      .innerJoin(pullRequest, eq(brief.pullRequestId, pullRequest.id))
      .where(
        and(
          scope.matchesPullRequest(),
          scope.matchesWorld(brief.installationId),
          eq(brief.id, key.briefId),
        ),
      )
      .for("update", { of: pullRequest });
    if (!target) {
      throw new ScopeViolationError("brief", key.briefId, scope.label);
    }
    return target;
  }

  async function lockState(
    tx: Tx,
    key: ReviewAttemptKey,
    target: Awaited<ReturnType<typeof lockTarget>>,
    includeReceipt = false,
  ) {
    const session = and(
      scope.matchesWorld(reviewSession.installationId),
      eq(reviewSession.reviewerId, key.reviewerId),
    );
    const [locked] = await tx
      .select({ id: reviewSession.id })
      .from(reviewSession)
      .innerJoin(brief, eq(reviewSession.briefId, brief.id))
      .where(
        and(
          session,
          eq(brief.pullRequestId, target.pullId),
          lt(brief.headIndex, target.index),
        ),
      )
      .orderBy(desc(brief.headIndex))
      .limit(1)
      .for("update", { of: reviewSession });
    const [artifact] = await tx
      .select(
        includeReceipt ? { id: brief.id, body: brief.body } : { id: brief.id },
      )
      .from(brief)
      .where(
        and(
          scope.matchesChild(brief.installationId, brief.pullRequestId),
          eq(brief.id, key.briefId),
        ),
      )
      .for("update");
    await tx
      .select({ id: reviewSession.id })
      .from(reviewSession)
      .where(and(session, eq(reviewSession.briefId, key.briefId)))
      .for("update");
    const parsed =
      !artifact || !("body" in artifact) || typeof artifact.body !== "string"
        ? undefined
        : readBriefSessionFacts(artifact.body);
    const facts = parsed?.ok ? parsed.value : undefined;
    const reuse = facts ? { key, facts } : undefined;
    const view = await createReviewSessionRepository(tx, scope, reuse).preview(
      key,
    );
    if (view.ok && view.value.carriedFrom?.sessionId !== locked?.id) {
      return STALE;
    }
    return view.ok ? ({ ok: true, value: view.value, facts } as const) : view;
  }

  function held(key: ReviewAttemptKey, claim: string) {
    return and(
      owned(key),
      eq(reviewAttempt.account, key.account),
      eq(reviewAttempt.publishClaim, claim),
    );
  }

  async function rejectHeld(
    tx: Tx,
    key: ReviewAttemptKey,
    claim: string,
    reason: "interrupted" | "unsent",
  ): Promise<boolean> {
    const releasable =
      reason === "interrupted"
        ? eq(reviewAttempt.status, ReviewAttemptStatuses.CLAIMED)
        : inArray(reviewAttempt.status, [
            ReviewAttemptStatuses.CLAIMED,
            ReviewAttemptStatuses.DISPATCHED,
          ]);
    const rows = await tx
      .update(reviewAttempt)
      .set({ status: ReviewAttemptStatuses.REJECTED })
      .where(and(held(key, claim), releasable))
      .returning({ id: reviewAttempt.id });
    if (!rows.length) {
      return false;
    }
    const released = await createReviewSessionRepository(
      tx,
      scope,
    ).releaseClaim(key, { claim });
    if (!released.ok) {
      throw new Error("rejected review lost its session");
    }
    return true;
  }

  /**
   * Frees every reservation that would make a new preview unsafe. False while
   * one may still be delivering: a review sent or left open on any Brief of
   * the PR, or a claim on this one that has not had its full lease.
   */
  async function releaseAbandoned(
    tx: Tx,
    key: ReviewAttemptKey,
    pullId: PullRequestRowId,
  ): Promise<boolean> {
    const active = await tx
      .select({
        briefId: reviewAttempt.briefId,
        account: reviewAttempt.account,
        claim: reviewAttempt.publishClaim,
        status: reviewAttempt.status,
        createdAt: reviewAttempt.createdAt,
        reviewId: reviewAttempt.reviewId,
        comments: reviewAttempt.comments,
      })
      .from(reviewAttempt)
      .innerJoin(brief, eq(brief.id, reviewAttempt.briefId))
      .where(
        and(
          ownedOnPull(key, pullId),
          inArray(reviewAttempt.status, [
            ReviewAttemptStatuses.CLAIMED,
            ReviewAttemptStatuses.DISPATCHED,
          ]),
        ),
      );
    for (const row of active) {
      const { briefId, account, claim, status, createdAt } = row;
      const unsettled =
        status === ReviewAttemptStatuses.DISPATCHED || isReviewLeftOpen(row);
      if (unsettled || claim === null) {
        return false;
      }
      // Fencing the old claim makes any later dispatch by its sender fail.
      const leased = !isLeaseOver(createdAt);
      if (leased && briefId !== key.briefId) {
        continue;
      }
      const holder = { ...key, briefId, account };
      if (leased || !(await rejectHeld(tx, holder, claim, "interrupted"))) {
        return false;
      }
    }
    return true;
  }

  const attempts: ReviewAttempts = {
    async listUnsettled(key, unconfirmedPreviewId) {
      const [target] = await db
        .select({ pullId: brief.pullRequestId })
        .from(brief)
        .where(
          and(
            scope.matchesChild(brief.installationId, brief.pullRequestId),
            eq(brief.id, key.briefId),
          ),
        );
      if (!target) {
        return [];
      }
      const named =
        unconfirmedPreviewId === undefined
          ? undefined
          : and(
              eq(reviewAttempt.previewId, unconfirmedPreviewId),
              eq(reviewAttempt.status, ReviewAttemptStatuses.CONFIRMED),
            );
      const rows = await db
        .select(getTableColumns(reviewAttempt))
        .from(reviewAttempt)
        .innerJoin(brief, eq(brief.id, reviewAttempt.briefId))
        .where(
          and(
            ownedOnPull(key, target.pullId),
            or(
              inArray(reviewAttempt.status, [
                ReviewAttemptStatuses.CLAIMED,
                ReviewAttemptStatuses.DISPATCHED,
              ]),
              named,
            ),
          ),
        )
        .orderBy(reviewAttempt.id);
      return rows.filter(
        (row) =>
          row.status !== ReviewAttemptStatuses.CLAIMED || isReviewLeftOpen(row),
      );
    },
    async progress(key, previewId) {
      const [row] = await db
        .select({
          status: reviewAttempt.status,
          createdAt: reviewAttempt.createdAt,
          version: reviewAttempt.version,
          reviewId: reviewAttempt.reviewId,
        })
        .from(reviewAttempt)
        .innerJoin(brief, eq(brief.id, reviewAttempt.briefId))
        .where(
          and(
            owned(key),
            scope.matchesChild(brief.installationId, brief.pullRequestId),
            eq(reviewAttempt.previewId, previewId),
            eq(reviewAttempt.account, key.account),
          ),
        );
      if (!row) {
        return undefined;
      }
      const expired = Date.now() - row.createdAt.getTime() >= PREVIEW_TTL_MS;
      const stale =
        row.status === ReviewAttemptStatuses.PREVIEW &&
        (expired || row.version !== VERSION);
      const deliveryUncertain =
        row.status === ReviewAttemptStatuses.DISPATCHED ||
        row.status === ReviewAttemptStatuses.CLAIMED;
      return {
        confirmed: row.status === ReviewAttemptStatuses.CONFIRMED,
        deliveryUncertain,
        requiresNewPreview:
          stale || row.status === ReviewAttemptStatuses.REJECTED,
        reviewId: row.reviewId,
      };
    },
    async pending(key, claim, { reviewId, reviewNodeId, comments }) {
      return db.transaction(async (tx) => {
        await lockTarget(tx, key);
        const rows = await tx
          .update(reviewAttempt)
          .set({ reviewId, reviewNodeId, comments })
          .where(
            and(
              held(key, claim),
              eq(reviewAttempt.status, ReviewAttemptStatuses.CLAIMED),
            ),
          )
          .returning({ id: reviewAttempt.id });
        return rows.length === 1;
      });
    },
    async dispatch(key, claim, content) {
      return db.transaction(async (tx) => {
        await lockTarget(tx, key);
        const rows = await tx
          .update(reviewAttempt)
          .set({
            body: content.body,
            comments: content.comments,
            status: ReviewAttemptStatuses.DISPATCHED,
          })
          .where(
            and(
              held(key, claim),
              eq(reviewAttempt.status, ReviewAttemptStatuses.CLAIMED),
              isNotNull(reviewAttempt.reviewId),
            ),
          )
          .returning({ id: reviewAttempt.id });
        return rows.length === 1;
      });
    },
    async leaveOpen(key, claim) {
      await db.transaction(async (tx) => {
        await lockTarget(tx, key);
        await tx
          .update(reviewAttempt)
          .set({ status: ReviewAttemptStatuses.DISPATCHED, body: UNSENT_BODY })
          .where(
            and(
              held(key, claim),
              eq(reviewAttempt.status, ReviewAttemptStatuses.CLAIMED),
              isNotNull(reviewAttempt.reviewId),
              isNotNull(reviewAttempt.comments),
            ),
          );
      });
    },
    async reject(key, claim, reason) {
      // After a throw, only a reservation that never crossed the durable
      // dispatch boundary is safe to release.
      await db.transaction(async (tx) => {
        await lockTarget(tx, key);
        await rejectHeld(tx, key, claim, reason);
      });
    },
    async confirm(key, claim, reviewId, delivered) {
      const { posted, finishedOnGitHub, ...content } = delivered ?? {};
      const comments = posted && { comments: JSON.stringify(posted) };
      // One transaction, so a lost write leaves the attempt open for the next
      // check. A refusal to settle still records the review as published.
      const { found, settled } = await db.transaction(async (tx) => {
        await lockTarget(tx, key);
        const rows = await tx
          .update(reviewAttempt)
          .set({
            ...content,
            ...comments,
            finishedOnGitHub,
            status: ReviewAttemptStatuses.CONFIRMED,
          })
          .where(
            and(
              held(key, claim),
              eq(reviewAttempt.reviewId, reviewId),
              inArray(reviewAttempt.status, [
                ReviewAttemptStatuses.CLAIMED,
                ReviewAttemptStatuses.DISPATCHED,
                ReviewAttemptStatuses.CONFIRMED,
              ]),
            ),
          )
          .returning({ id: reviewAttempt.id });
        if (!rows.length) {
          return { found: false, settled: false };
        }
        const sessions = createReviewSessionRepository(tx, scope);
        if (finishedOnGitHub && posted) {
          const partial = { githubReviewId: reviewId, posted };
          const freed = await sessions.releaseClaim(key, { claim, partial });
          if (!freed.ok) {
            throw new Error("submitted review lost its session");
          }
        }
        const settling = await sessions.settleClaim(key, {
          claim,
          githubReviewId: reviewId,
        });
        return { found: true, settled: settling.ok };
      });
      if (!found) {
        throw new Error("submitted review lost its reservation");
      }
      if (!settled) {
        throw new Error("submitted review lost its session");
      }
    },
    async shared(briefId) {
      return db
        .select({
          reviewId: reviewAttempt.reviewId,
          account: reviewAttempt.account,
          outcome: reviewAttempt.outcome,
          body: reviewAttempt.body,
          comments: reviewAttempt.comments,
        })
        .from(reviewAttempt)
        .innerJoin(brief, eq(brief.id, reviewAttempt.briefId))
        .where(
          and(
            scope.matchesChild(brief.installationId, brief.pullRequestId),
            scope.matchesWorld(reviewAttempt.installationId),
            eq(brief.id, briefId),
            eq(reviewAttempt.status, ReviewAttemptStatuses.CONFIRMED),
          ),
        )
        .orderBy(desc(reviewAttempt.reviewId));
    },
    preview(key, project, includeReceipt = false) {
      return db.transaction(async (tx) => {
        const target = await lockTarget(tx, key);
        if (!(await releaseAbandoned(tx, key, target.pullId))) {
          return IN_DOUBT;
        }
        const view = await lockState(tx, key, target, includeReceipt);
        if (!view.ok) {
          return view;
        }
        const state = readState(view.value, view.facts);
        const projected = project(state);
        if (!projected.ok) {
          return projected;
        }
        await tx
          .delete(reviewAttempt)
          .where(
            and(
              owned(key),
              eq(reviewAttempt.status, ReviewAttemptStatuses.PREVIEW),
            ),
          );
        const content = projected.value;
        const [saved] = await tx
          .insert(reviewAttempt)
          .values({
            briefId: key.briefId,
            reviewerId: key.reviewerId,
            account: key.account,
            installationId: scope.installationId,
            version: VERSION,
            status: ReviewAttemptStatuses.PREVIEW,
            fingerprint: fingerprintSession(view.value),
            body: content.body,
            outcome: content.outcome,
            draftIds: state.drafts.map((draft) => draft.id),
          })
          .returning({ previewId: reviewAttempt.previewId });
        if (!saved) {
          throw new Error("review preview missing after insert");
        }
        return {
          ok: true,
          value: { previewId: saved.previewId, content },
        } as const;
      });
    },
    claim(key, previewId) {
      return db.transaction(async (tx) => {
        const target = await lockTarget(tx, key);
        const predicate = and(
          owned(key),
          eq(reviewAttempt.previewId, previewId),
          eq(reviewAttempt.account, key.account),
        );
        const [row] = await tx
          .select()
          .from(reviewAttempt)
          .where(predicate)
          .for("update");
        if (!row) {
          return STALE;
        }
        if (row.status !== ReviewAttemptStatuses.PREVIEW) {
          const { status, publishClaim, createdAt } = row;
          const abandoned =
            status === ReviewAttemptStatuses.CLAIMED &&
            publishClaim !== null &&
            isLeaseOver(createdAt) &&
            !isReviewLeftOpen(row) &&
            (await rejectHeld(tx, key, publishClaim, "interrupted"));
          const settled = abandoned ? ReviewAttemptStatuses.REJECTED : status;
          return { ok: true, value: { ...row, status: settled } } as const;
        }
        const view = await lockState(tx, key, target);
        if (!view.ok) {
          return view;
        }
        const expired = Date.now() - row.createdAt.getTime() >= PREVIEW_TTL_MS;
        if (
          expired ||
          row.version !== VERSION ||
          row.fingerprint !== fingerprintSession(view.value)
        ) {
          await tx
            .update(reviewAttempt)
            .set({ status: ReviewAttemptStatuses.REJECTED })
            .where(predicate);
          return STALE;
        }
        const claimed = await createReviewSessionRepository(tx, scope, {
          key,
          view: view.value,
        }).claimDrafts(key, { draftIds: row.draftIds });
        if (!claimed.ok) {
          return claimed;
        }
        await tx
          .update(reviewAttempt)
          .set({
            status: ReviewAttemptStatuses.CLAIMED,
            publishClaim: claimed.value.claim,
          })
          .where(predicate);
        return {
          ok: true,
          value: { claim: claimed.value, body: row.body, outcome: row.outcome },
        } as const;
      });
    },
  };
  return traceStore("reviewAttempts", attempts);
}
