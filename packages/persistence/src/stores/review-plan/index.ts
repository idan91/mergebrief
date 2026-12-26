import { isDeepStrictEqual } from "node:util";
import { and, asc, eq, gt, inArray, sql } from "drizzle-orm";
import {
  ReviewPlanTargetKinds,
  ReviewPlanStatuses,
  type ReviewPlan,
  type ReviewPlanRevision,
} from "types/reviews";
import type { Tx } from "../../db/handle";
import { brief } from "../../schema/brief";
import { reviewSession } from "../../schema/review-session";
import { reviewPlan } from "../../schema/review-plan";
import type { ReviewSessionId } from "../../types";
import type { RowScope } from "../scope";
import type {
  ReviewSessionKey,
  SessionOperationResult,
} from "../review-session";
import { carryPlan } from "./carry-plan";
import { readQuestionPlacement, verifyQuestions } from "./continuity";
import { readOutcomePlacement } from "./outcome-placement";
import { ReviewPlanBodySchema } from "./schemas";
import {
  ReviewPlanErrorCodes,
  type ClearReviewPlanInput,
  type SetReviewPlanInput,
  type ReviewPlanCarry,
} from "./types";

const BODY_VERSION = 1;
const INITIAL_VERSION = 1;
// Include cleared IDs. A stale creation must never replace a tombstone.
const MAX_PLAN_RECORDS = 1024;

function selectPlans(tx: Tx, scope: RowScope, sessionId: ReviewSessionId) {
  const parent = tx
    .select({ id: reviewSession.id })
    .from(reviewSession)
    .innerJoin(brief, eq(reviewSession.briefId, brief.id))
    .where(
      and(
        scope.matchesWorld(reviewSession.installationId),
        scope.matchesChild(brief.installationId, brief.pullRequestId),
        eq(reviewSession.id, sessionId),
      ),
    );
  return and(
    scope.matchesWorld(reviewPlan.installationId),
    inArray(reviewPlan.reviewSessionId, parent),
  );
}

function refusePlan(): SessionOperationResult<never> {
  return {
    ok: false,
    error: {
      code: ReviewPlanErrorCodes.PLAN_INCOMPATIBLE,
      message: "Unsupported review plan",
    },
  };
}

function refuseConflict(): SessionOperationResult<never> {
  return {
    ok: false,
    error: {
      code: ReviewPlanErrorCodes.PLAN_CONFLICT,
      message: "Review plan or revision changed",
    },
  };
}

export function checkPlanWriter(
  key: ReviewSessionKey,
): SessionOperationResult<void> {
  const version = key.planWriterVersion ?? BODY_VERSION;
  if (version < BODY_VERSION) {
    return refusePlan();
  }
  return { ok: true, value: undefined };
}

export async function checkPlanClaim(
  tx: Tx,
  scope: RowScope,
  sessionId: ReviewSessionId,
  key: ReviewSessionKey,
): Promise<SessionOperationResult<void>> {
  const version = Math.min(key.planWriterVersion ?? BODY_VERSION, BODY_VERSION);
  const owned = selectPlans(tx, scope, sessionId);
  const rows = await tx
    .select({ id: reviewPlan.id })
    .from(reviewPlan)
    .where(and(owned, gt(reviewPlan.bodyVersion, version)))
    .limit(1);
  if (rows.length > 0) {
    return refusePlan();
  }
  return { ok: true, value: undefined };
}

function parsePlan(
  row: typeof reviewPlan.$inferSelect,
): SessionOperationResult<ReviewPlan> {
  if (row.bodyVersion !== BODY_VERSION || row.body === null) {
    return refusePlan();
  }
  const parsed = ReviewPlanBodySchema.safeParse(JSON.parse(row.body));
  if (!parsed.success) {
    return refusePlan();
  }
  return {
    ok: true,
    value: { id: row.planId, version: row.version, ...parsed.data },
  };
}

export async function readPlans(
  tx: Tx,
  scope: RowScope,
  sessionId: ReviewSessionId,
  carry?: ReviewPlanCarry,
): Promise<SessionOperationResult<ReviewPlan[]>> {
  const rows = await tx
    .select()
    .from(reviewPlan)
    .where(selectPlans(tx, scope, sessionId))
    .orderBy(asc(reviewPlan.id))
    .limit(MAX_PLAN_RECORDS + 1);
  if (rows.length > MAX_PLAN_RECORDS) {
    return refusePlan();
  }
  const plans: ReviewPlan[] = [];
  const copies: (typeof reviewPlan.$inferInsert)[] = [];
  if (rows.length > 0 && carry?.destination !== undefined) {
    const capable = checkPlanWriter(carry.key);
    if (!capable.ok) {
      return capable;
    }
  }
  const active = new Map<string, ReviewPlan>();
  for (const row of rows) {
    if (row.bodyVersion !== BODY_VERSION) {
      return refusePlan();
    }
    if (row.body === null) {
      continue;
    }
    const plan = parsePlan(row);
    if (!plan.ok) {
      return plan;
    }
    active.set(row.planId, plan.value);
  }
  if (!carry) {
    return { ok: true, value: [...active.values()] };
  }
  const needsHistory = Array.from(active.values()).some(
    ({ lastVerified }) =>
      lastVerified.target.kind === ReviewPlanTargetKinds.QUESTION &&
      lastVerified.evidence.length > 0 &&
      lastVerified.revision.headIndex === carry.chain.start,
  );
  const matches = needsHistory
    ? await verifyQuestions(tx, scope, carry.chain)
    : [];
  for (const row of rows) {
    let body = row.body;
    const plan = active.get(row.planId);
    if (plan) {
      const placed = carryPlan(plan, carry.chain, matches);
      plans.push(placed);
      if (carry.destination !== undefined) {
        const { id: _id, version: _version, ...data } = placed;
        body = JSON.stringify(data);
      }
    }
    if (carry.destination !== undefined) {
      copies.push({
        installationId: scope.installationId,
        reviewSessionId: carry.destination,
        planId: row.planId,
        version: row.version,
        bodyVersion: BODY_VERSION,
        body,
      });
    }
  }
  if (copies.length > 0) {
    await tx.insert(reviewPlan).values(copies);
  }
  return { ok: true, value: plans };
}

async function findPlan(
  tx: Tx,
  scope: RowScope,
  sessionId: ReviewSessionId,
  input: SetReviewPlanInput | ClearReviewPlanInput,
): Promise<SessionOperationResult<ReviewPlan | undefined>> {
  const owned = selectPlans(tx, scope, sessionId);
  const rows = await tx
    .select()
    .from(reviewPlan)
    .where(and(owned, eq(reviewPlan.planId, input.id)));
  const row = rows[0];
  if (row?.version !== input.expectedVersion || row?.body === null) {
    return refuseConflict();
  }
  if (row === undefined) {
    return { ok: true, value: undefined };
  }
  return parsePlan(row);
}

async function resolveOriginal(
  tx: Tx,
  scope: RowScope,
  key: ReviewSessionKey,
  input: SetReviewPlanInput,
) {
  if (!input.target) {
    return input.original;
  }
  if (input.target.kind === ReviewPlanTargetKinds.OUTCOME) {
    return readOutcomePlacement(
      tx,
      scope,
      key.briefId,
      input.target,
      input.authorizedResultId,
    );
  }
  return readQuestionPlacement(tx, scope, key.briefId, input.target);
}

export async function setPlan(
  tx: Tx,
  scope: RowScope,
  sessionId: ReviewSessionId,
  revision: ReviewPlanRevision,
  key: ReviewSessionKey,
  input: SetReviewPlanInput,
): Promise<SessionOperationResult<ReviewPlan>> {
  const held = await findPlan(tx, scope, sessionId, input);
  if (!held.ok) {
    return held;
  }
  const previous = held.value;
  const original = await resolveOriginal(tx, scope, key, input);
  if (
    previous === undefined &&
    !isDeepStrictEqual(original?.revision, revision)
  ) {
    return refuseConflict();
  }
  if (previous !== undefined && original !== undefined) {
    return refuseConflict();
  }

  const {
    id,
    expectedVersion,
    target: _target,
    authorizedResultId: _authorizedResultId,
    original: _original,
    ...decision
  } = input;
  if (decision.wording === undefined && previous?.wording !== undefined) {
    decision.wording = previous.wording;
  }
  const parsed = ReviewPlanBodySchema.safeParse({
    original: previous?.original ?? original,
    ...decision,
    lastVerified: previous?.lastVerified ?? original,
    status: previous?.status ?? ReviewPlanStatuses.ORIGINAL,
    decidedAtRevision: revision,
  });
  if (!parsed.success) {
    return refusePlan();
  }
  const version =
    expectedVersion === undefined ? INITIAL_VERSION : expectedVersion + 1;
  const values = {
    version,
    bodyVersion: BODY_VERSION,
    body: JSON.stringify(parsed.data),
  };
  if (previous === undefined) {
    const owned = selectPlans(tx, scope, sessionId);
    if (original?.target.kind === ReviewPlanTargetKinds.OUTCOME) {
      // The session write lock serialises independent creation IDs from two tabs.
      const [duplicate] = await tx
        .select({ id: reviewPlan.id })
        .from(reviewPlan)
        .where(
          and(
            owned,
            sql`${reviewPlan.body}::json #>> '{original,target,kind}' = ${original.target.kind}`,
            sql`${reviewPlan.body}::json #>> '{original,target,id}' = ${original.target.id}`,
          ),
        )
        .limit(1);
      if (duplicate) {
        return refuseConflict();
      }
    }
    const [full] = await tx
      .select({ id: reviewPlan.id })
      .from(reviewPlan)
      .where(owned)
      .offset(MAX_PLAN_RECORDS - 1)
      .limit(1);
    if (full) {
      return {
        ok: false,
        error: {
          code: "session-record-limit-reached",
          message: "Review plan limit reached",
        },
      };
    }
    await tx.insert(reviewPlan).values({
      installationId: scope.installationId,
      reviewSessionId: sessionId,
      planId: id,
      ...values,
    });
  } else {
    const owned = selectPlans(tx, scope, sessionId);
    await tx
      .update(reviewPlan)
      .set(values)
      .where(and(owned, eq(reviewPlan.planId, id)));
  }
  return { ok: true, value: { id, version, ...parsed.data } };
}

export async function clearPlan(
  tx: Tx,
  scope: RowScope,
  sessionId: ReviewSessionId,
  input: ClearReviewPlanInput,
): Promise<SessionOperationResult<number>> {
  const held = await findPlan(tx, scope, sessionId, input);
  if (!held.ok) {
    return held;
  }
  if (held.value === undefined) {
    return refuseConflict();
  }
  const version = held.value.version + 1;
  const owned = selectPlans(tx, scope, sessionId);
  await tx
    .update(reviewPlan)
    .set({ version, body: null })
    .where(and(owned, eq(reviewPlan.planId, input.id)));
  return { ok: true, value: version };
}
