import { and, eq, sql } from "drizzle-orm";
import {
  internal,
  type AppDatabase,
  type AppDrizzle,
  type Tx,
} from "../../db/handle";
import { brief } from "../../schema/brief";
import { explanationAttempt } from "../../schema/explanation";
import { pullRequest } from "../../schema/pull-request";
import { ExplanationOrigins } from "../../types";
import { lockPolicy } from "../explanation-dispatch/access";
import { enqueueRequest } from "../explanation-request";
import type { HistoryTarget } from "../explanation-history/types";
import type { ExplanationRequestDetails } from "../explanation-request/types";
import { createGenerationProjection } from "../generation";
import { resolveScope, type RowScope } from "../scope";
import type { ScopeContext } from "../scope-context";
import { utcDayBounds } from "../utc-day";
import { AutomaticRefusals, type AutomaticExplanationResult } from "./types";

const caller = { origin: ExplanationOrigins.AUTOMATIC };

function selectParent(
  tx: Tx,
  scope: RowScope,
  { pullRequestId }: ExplanationRequestDetails,
) {
  return tx
    .select({ repoId: pullRequest.repoId })
    .from(pullRequest)
    .where(and(scope.matchesPullRequest(), eq(pullRequest.id, pullRequestId)));
}

/** Whether the Brief's body as stored now has had its automatic attempt, however it ended. */
async function hasAttempt(
  executor: AppDrizzle,
  scope: RowScope,
  { pullRequestId, briefId }: HistoryTarget,
) {
  const requested = sql`${explanationAttempt.inputs}::jsonb #>> '{inputs,briefDigest}'`;
  const stored = sql`encode(sha256(convert_to(${brief.body}, 'UTF8')), 'hex')`;
  const [row] = await executor
    .select({ id: explanationAttempt.id })
    .from(explanationAttempt)
    .innerJoin(brief, eq(brief.id, explanationAttempt.briefId))
    .where(
      and(
        scope.matchesChild(
          explanationAttempt.installationId,
          explanationAttempt.pullRequestId,
        ),
        eq(explanationAttempt.pullRequestId, pullRequestId),
        eq(explanationAttempt.briefId, briefId),
        eq(explanationAttempt.origin, ExplanationOrigins.AUTOMATIC),
        eq(requested, stored),
      ),
    )
    .limit(1);
  return row !== undefined;
}

/** Lets a run over a stored Brief skip the GitHub reads. Queueing checks it again under the lock. */
export async function hasAutomaticExplanation(
  handle: AppDatabase,
  ctx: ScopeContext,
  target: HistoryTarget,
): Promise<boolean> {
  return hasAttempt(internal(handle), resolveScope(ctx), target);
}

/**
 * Queue the explanation the Operator's policy asks for after a Brief: at most
 * one for each stored body, a failed one included, which is a reviewer's to
 * retry. Only the worker calls this. No request over HTTP reaches it.
 * `delaySeconds` holds the job back for a caller that runs the attempt itself.
 */
export async function queueAutomaticExplanation(
  handle: AppDatabase,
  ctx: ScopeContext,
  details: ExplanationRequestDetails,
  delaySeconds = 0,
): Promise<AutomaticExplanationResult> {
  const scope = resolveScope(ctx);
  if (scope.installationId === null) {
    return { ok: false, error: AutomaticRefusals.DENIED };
  }
  const projection = createGenerationProjection(handle, ctx);
  const today = utcDayBounds(new Date());
  if (await projection.readCapReached(today)) {
    return { ok: false, error: AutomaticRefusals.BUDGET };
  }

  const { inputs } = details;
  const request = { ...details, caller };
  return internal(handle).transaction(async (tx) => {
    const [parent] = await selectParent(tx, scope, details);
    if (!parent) {
      return { ok: false, error: AutomaticRefusals.DENIED };
    }
    const { repoId } = parent;
    // Match dispatch: the policy is locked before the pull request.
    if (!(await lockPolicy(tx, { caller, ctx, inputs, repoId }))) {
      return { ok: false, error: AutomaticRefusals.DISABLED };
    }
    // Two runs settling one Brief take turns, so the second reads the first's attempt.
    await selectParent(tx, scope, details).for("update");
    if (await hasAttempt(tx, scope, details)) {
      return { ok: false, error: AutomaticRefusals.DUPLICATE };
    }
    return enqueueRequest(tx, scope, request, { delaySeconds });
  });
}
