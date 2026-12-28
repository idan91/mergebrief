import { isDeepStrictEqual } from "node:util";
import { createHash } from "node:crypto";
import { and, desc, eq, exists, inArray, or, sql, isNull } from "drizzle-orm";
import { PrStates } from "types/pull-requests";
import type { Mutable } from "types/utils";
import {
  ExplanationAttemptStates,
  ExplanationRequestDispositions,
  type ExplanationAttemptState,
} from "types/explanation";
import {
  internal,
  type AppDatabase,
  type AppDrizzle,
  type Tx,
} from "../../db/handle";
import {
  explanationAttempt,
  explanationResult,
} from "../../schema/explanation";
import { pullRequest } from "../../schema/pull-request";
import { ExplanationOrigins, type ExplanationOrigin } from "../../types";
import { readPublicReason } from "../explanation-completion/reasons";
import { insertResult } from "../explanation-completion/result";
import { ExplanationCompletionReasons } from "../explanation-completion/types";
import type { HistoryTarget } from "../explanation-history/types";
import { checkRequest, readSourceIds } from "./eligibility";
import {
  addExplanationJob,
  hasLostExplanationJob,
  promoteExplanationJob,
} from "../queue";
import { recordLiveRead } from "../live-read";
import { resolveScope, type RowScope } from "../scope";
import { safeParseScopeContext, type ScopeContext } from "../scope-context";
import { traceStore } from "../trace-store";
import { describeStoredRequest, readStoredRequest } from "./caller";
import { copyEqualAnswer } from "./reuse";
import { ExplanationInputsSchema, INPUT_VERSION } from "./schemas";
import {
  ExplanationRequestErrors,
  type AttributedExplanationRequest,
  type ConfirmedExplanationMerge,
  type ExplanationCaller,
  type ExplanationInputs,
  type ExplanationStatus,
  type ExplanationQueueOptions,
  type ExplanationRequestDetails,
  type ExplanationRequests,
  type ExplanationRequestResult,
  type StoredExplanationRequest,
} from "./types";

/** The largest stored size the previous release sends, in one request. */
const PREVIOUS_MAX_SIZE = 272_000;

function isLargeRequest({ inputTokens, parts }: ExplanationInputs): boolean {
  const isSplit = parts !== undefined;
  const isOverPrevious = inputTokens > PREVIOUS_MAX_SIZE;
  const large = isSplit || isOverPrevious;
  return large;
}

function deriveRequestKey(scope: RowScope, request: ExplanationRequestDetails) {
  const { pullRequestId, briefId, inputs } = request;
  const sources = inputs.sources.map((source) => JSON.stringify(source));
  const identity = JSON.stringify({
    version: INPUT_VERSION,
    installationId: String(scope.installationId),
    ownerUserId: String(scope.ownerUserId),
    pullRequestId: String(pullRequestId),
    briefId: String(briefId),
    inputs: { ...inputs, sources: sources.toSorted() },
  });
  return createHash("sha256").update(identity).digest("hex");
}

/** Longer than a call and its checks can take, so only a dead worker leaves a run open past it. */
const ABANDONED_AFTER = sql`interval '15 minutes'`;
const isAbandoned = and(
  inArray(explanationAttempt.state, [
    ExplanationAttemptStates.DISPATCHING,
    ExplanationAttemptStates.VALIDATING,
  ]),
  sql`${explanationAttempt.dispatchedAt} < clock_timestamp() - ${ABANDONED_AFTER}`,
);

const statusColumns = {
  id: explanationAttempt.id,
  state: sql<ExplanationAttemptState>`case when ${isAbandoned} then ${ExplanationAttemptStates.UNCERTAIN} else ${explanationAttempt.state} end`,
  startedAt: explanationAttempt.createdAt,
};

export async function readAttempt(
  db: AppDrizzle,
  scope: RowScope,
  id: bigint | HistoryTarget,
): Promise<StoredExplanationRequest | undefined> {
  const scoped = scope.matchesChild(
    explanationAttempt.installationId,
    explanationAttempt.pullRequestId,
  );
  const match =
    typeof id === "bigint"
      ? eq(explanationAttempt.id, id)
      : and(
          eq(explanationAttempt.pullRequestId, id.pullRequestId),
          eq(explanationAttempt.briefId, id.briefId),
        );
  const [row] = await db
    .select({
      ...statusColumns,
      failure: explanationAttempt.failure,
      completedAt: explanationAttempt.completedAt,
      requestKey: explanationAttempt.requestKey,
      origin: explanationAttempt.origin,
      reviewerId: explanationAttempt.reviewerId,
      pullRequestId: explanationAttempt.pullRequestId,
      briefId: explanationAttempt.briefId,
      inputs: explanationAttempt.inputs,
      repoId: pullRequest.repoId,
      repoSlug: pullRequest.repoSlug,
      prNumber: pullRequest.prNumber,
    })
    .from(explanationAttempt)
    .innerJoin(
      pullRequest,
      eq(pullRequest.id, explanationAttempt.pullRequestId),
    )
    .where(and(scope.matchesPullRequest(), scoped, match))
    .orderBy(desc(explanationAttempt.id))
    .limit(1);
  if (!row) {
    return undefined;
  }

  const stored = readStoredRequest(row);
  if (!stored) {
    return undefined;
  }
  const {
    failure,
    completedAt,
    origin: _origin,
    reviewerId: _id,
    ...fields
  } = row;
  const reason = readPublicReason(failure);
  const request: Mutable<StoredExplanationRequest> = {
    ...fields,
    ctx: scope.ctx,
    repoSlug: row.repoSlug ?? undefined,
    ...stored,
  };
  if (completedAt) {
    request.finishedAt = completedAt;
  }
  if (reason) {
    request.reason = reason;
  }
  const expectedKey = deriveRequestKey(scope, request);
  if (expectedKey !== row.requestKey) {
    return undefined;
  }
  return request;
}

// Only the worker may resolve scope from an attempt. Read the body through that scope.
export async function readExplanationJob(
  handle: AppDatabase,
  id: bigint,
): Promise<StoredExplanationRequest | undefined> {
  const db = internal(handle);
  const [parent] = await db
    .select({
      installationId: pullRequest.installationId,
      ownerUserId: pullRequest.ownerUserId,
    })
    .from(explanationAttempt)
    .innerJoin(
      pullRequest,
      eq(pullRequest.id, explanationAttempt.pullRequestId),
    )
    .where(eq(explanationAttempt.id, id));
  const ctx = safeParseScopeContext(parent);
  if (!ctx.ok) {
    return undefined;
  }

  const requests = createExplanationRequests(handle, ctx.value);
  const request = await requests.read(id);
  if (request?.state !== ExplanationAttemptStates.WAITING) {
    return undefined;
  }
  return request;
}

/** The worker refuses a request past its expiry, so one still waiting then has failed, as has one no worker will run. */
async function readOutcome(db: AppDrizzle, request: StoredExplanationRequest) {
  const { id, state, reason, startedAt, expiresAt } = request;
  const ended =
    state === ExplanationAttemptStates.WAITING &&
    (expiresAt.getTime() <= Date.now() ||
      (await hasLostExplanationJob(db, id, startedAt)));
  return ended
    ? {
        state: ExplanationAttemptStates.FAILED,
        reason: ExplanationCompletionReasons.TIMEOUT,
      }
    : { state, reason };
}

const RUNNING_STATES = [
  ExplanationAttemptStates.WAITING,
  ExplanationAttemptStates.DISPATCHING,
  ExplanationAttemptStates.VALIDATING,
];

/** An uncertain run may have been charged, so only a reviewer's own click pays for another. */
function listJoinable({ origin }: ExplanationCaller) {
  return origin === ExplanationOrigins.REVIEWER
    ? RUNNING_STATES
    : [...RUNNING_STATES, ExplanationAttemptStates.UNCERTAIN];
}

// The parent lock also fences dispatch. A worker holding the old job must lose its measurement claim.
async function retireWaitingAttempt(
  tx: Tx,
  scope: RowScope,
  request: ExplanationRequestDetails,
  key: string,
  origin: ExplanationOrigin,
) {
  const scoped = scope.matchesChild(
    explanationAttempt.installationId,
    explanationAttempt.pullRequestId,
  );
  await tx
    .update(explanationAttempt)
    .set({
      state: ExplanationAttemptStates.FAILED,
      failure: ExplanationCompletionReasons.STALE,
      runId: null,
      completedAt: sql`clock_timestamp()`,
    })
    .where(
      and(
        scoped,
        eq(explanationAttempt.pullRequestId, request.pullRequestId),
        eq(explanationAttempt.briefId, request.briefId),
        eq(explanationAttempt.requestKey, key),
        eq(explanationAttempt.origin, origin),
        eq(explanationAttempt.state, ExplanationAttemptStates.WAITING),
        isNull(explanationAttempt.dispatchedAt),
      ),
    );
}

async function findEquivalent(
  tx: Tx,
  scope: RowScope,
  request: AttributedExplanationRequest,
  key: string,
) {
  const { pullRequestId, briefId, caller } = request;
  const scoped = scope.matchesChild(
    explanationAttempt.installationId,
    explanationAttempt.pullRequestId,
  );
  const retained = tx
    .select({ id: explanationResult.id })
    .from(explanationResult)
    .where(
      and(
        scope.matchesChild(
          explanationResult.installationId,
          explanationResult.pullRequestId,
        ),
        eq(explanationResult.pullRequestId, pullRequestId),
        eq(explanationResult.briefId, briefId),
        eq(explanationResult.attemptId, explanationAttempt.id),
      ),
    );
  const reusable = and(
    eq(explanationAttempt.state, ExplanationAttemptStates.COMPLETED),
    exists(retained),
  );
  const joinable = inArray(explanationAttempt.state, listJoinable(caller));
  await tx
    .update(explanationAttempt)
    .set({
      state: ExplanationAttemptStates.UNCERTAIN,
      completedAt: sql`clock_timestamp()`,
    })
    .where(
      and(
        scoped,
        eq(explanationAttempt.briefId, briefId),
        eq(explanationAttempt.requestKey, key),
        isAbandoned,
      ),
    );
  const [row] = await tx
    .select(statusColumns)
    .from(explanationAttempt)
    .where(
      and(
        scoped,
        eq(explanationAttempt.pullRequestId, pullRequestId),
        eq(explanationAttempt.briefId, briefId),
        eq(explanationAttempt.requestKey, key),
        or(joinable, reusable),
      ),
    )
    .orderBy(desc(explanationAttempt.id))
    .limit(1);
  if (row?.state === ExplanationAttemptStates.WAITING) {
    // A worker can die before it sends. Only a fresh confirmed request may
    // replace such work or expired work, and never after a generation was dispatched.
    const queued = await readAttempt(tx, scope, row.id);
    if (!queued) {
      return row;
    }
    const { id, startedAt, expiresAt } = queued;
    const lost = await hasLostExplanationJob(tx, id, startedAt);
    const expiry = sql`clock_timestamp() >= ${expiresAt.toISOString()}::timestamptz`;
    const [ended] = await tx
      .update(explanationAttempt)
      .set({
        state: ExplanationAttemptStates.FAILED,
        runId: null,
        failure: ExplanationCompletionReasons.TIMEOUT,
        completedAt: sql`clock_timestamp()`,
      })
      .where(
        and(
          scoped,
          eq(explanationAttempt.id, row.id),
          eq(explanationAttempt.state, ExplanationAttemptStates.WAITING),
          isNull(explanationAttempt.dispatchedAt),
          lost ? undefined : expiry,
        ),
      )
      .returning({ id: explanationAttempt.id });
    if (ended) {
      return undefined;
    }
  }
  return row;
}

async function findCompatibleAttempt(
  tx: Tx,
  scope: RowScope,
  request: AttributedExplanationRequest,
  key: string,
  mergedRequest: boolean,
) {
  const existing = await findEquivalent(tx, scope, request, key);
  const promote =
    request.caller.origin === ExplanationOrigins.REVIEWER &&
    existing?.state === ExplanationAttemptStates.WAITING;
  if (!promote) {
    return existing;
  }

  // Equal inputs already have the same size. Only a merge can require a transfer.
  const compatible = await promoteExplanationJob(tx, {
    id: existing.id,
    requiresCurrentWorker: mergedRequest,
  });
  if (compatible) {
    return existing;
  }
  await retireWaitingAttempt(
    tx,
    scope,
    request,
    key,
    ExplanationOrigins.REVIEWER,
  );
  return undefined;
}

export function createExplanationRequests(
  handle: AppDatabase,
  ctx: ScopeContext,
  options?: ExplanationQueueOptions,
): ExplanationRequests {
  const db = internal(handle);
  const scope = resolveScope(ctx);
  const requests: ExplanationRequests = {
    read(id) {
      return readAttempt(db, scope, id);
    },
    async status(target, selection, check) {
      const row = await readAttempt(
        db,
        scope,
        typeof selection === "bigint" ? selection : target,
      );
      if (!row) {
        return undefined;
      }
      if (typeof selection !== "bigint") {
        const staleAutomatic =
          selection.merged &&
          row.caller.origin === ExplanationOrigins.AUTOMATIC &&
          row.state === ExplanationAttemptStates.WAITING;
        const hidden =
          staleAutomatic ||
          row.inputs.briefDigest !== selection.briefDigest ||
          row.state === ExplanationAttemptStates.COMPLETED;
        if (hidden) {
          return undefined;
        }
      }
      const sameTarget =
        row.pullRequestId === target.pullRequestId &&
        row.briefId === target.briefId;
      if (!sameTarget) {
        return undefined;
      }

      const access = await Promise.all(row.inputs.sources.map(check));
      if (!access.every(Boolean)) {
        return undefined;
      }
      if (
        !isDeepStrictEqual(await readSourceIds(db, scope, row), row.sourceIds)
      ) {
        return undefined;
      }
      const { id, startedAt, finishedAt } = row;
      const { state, reason } = await readOutcome(db, row);
      const status: Mutable<ExplanationStatus> = { id, state, startedAt };
      if (reason) {
        status.reason = reason;
      }
      if (finishedAt) {
        status.finishedAt = finishedAt;
      }
      return status;
    },
    async request(input) {
      if (!options?.consumerAvailable) {
        return { ok: false, error: ExplanationRequestErrors.DISABLED };
      }
      const { pullRequestId, briefId, inputs, expiresAt } = input;
      const { reviewerId, grantId, credential } = input;
      const origin = ExplanationOrigins.REVIEWER;
      const request = {
        pullRequestId,
        briefId,
        expiresAt,
        inputs,
        caller: { origin, reviewerId, grantId, credential },
      };
      return db.transaction((tx) =>
        enqueueRequest(tx, scope, request, {
          confirmedMerge: input.confirmedMerge,
        }),
      );
    },
  };
  return traceStore("explanationRequests", requests);
}

/** Every origin shares the queue, so equal inputs meet in one attempt. */
export async function enqueueRequest(
  tx: Tx,
  scope: RowScope,
  unchecked: AttributedExplanationRequest,
  options: {
    delaySeconds?: number;
    confirmedMerge?: ConfirmedExplanationMerge | undefined;
  } = {},
): Promise<ExplanationRequestResult> {
  // The key hashes the parsed document, whose key order the schema fixes.
  const parsed = ExplanationInputsSchema.safeParse(unchecked.inputs);
  if (!parsed.success) {
    return { ok: false, error: ExplanationRequestErrors.INVALID };
  }
  const request = { ...unchecked, inputs: parsed.data };
  const requestKey = deriveRequestKey(scope, request);
  const { pullRequestId, briefId, caller } = request;
  const { confirmedMerge } = options;
  const checked = await checkRequest(
    tx,
    scope,
    request,
    confirmedMerge !== undefined,
  );
  if (typeof checked === "string") {
    return { ok: false, error: checked };
  }

  const { sourceIds, merged } = checked;
  const asked = caller.origin === ExplanationOrigins.REVIEWER;
  const mergedRequest = asked && (merged || confirmedMerge !== undefined);
  if (mergedRequest) {
    // The old API must see the merge before it can move this job to an open-only worker.
    const refresh =
      confirmedMerge &&
      (!merged || checked.repoSlug !== confirmedMerge.facts.repoSlug);
    if (refresh) {
      const { facts, baseline } = confirmedMerge;
      const matches =
        facts.lifecycle.state === PrStates.MERGED &&
        facts.headSha === request.inputs.headSha;
      if (!matches) {
        return { ok: false, error: ExplanationRequestErrors.STALE };
      }
      const recorded = await recordLiveRead(
        tx,
        scope,
        pullRequestId,
        facts,
        baseline,
      );
      if (!recorded) {
        return { ok: false, error: ExplanationRequestErrors.STALE };
      }
    }
    await retireWaitingAttempt(
      tx,
      scope,
      request,
      requestKey,
      ExplanationOrigins.AUTOMATIC,
    );
  }

  const existing = await findCompatibleAttempt(
    tx,
    scope,
    request,
    requestKey,
    mergedRequest,
  );
  if (existing) {
    const disposition =
      existing.state === ExplanationAttemptStates.COMPLETED
        ? ExplanationRequestDispositions.REUSED
        : ExplanationRequestDispositions.JOINED;
    return { ok: true, value: { ...existing, disposition } };
  }

  const attributed = { ...request, sourceIds };
  const copied = await copyEqualAnswer(tx, scope, attributed);
  const start =
    copied === undefined
      ? { state: ExplanationAttemptStates.WAITING }
      : {
          state: ExplanationAttemptStates.COMPLETED,
          completedAt: sql`clock_timestamp()`,
        };
  const [row] = await tx
    .insert(explanationAttempt)
    .values({
      installationId: scope.installationId,
      pullRequestId,
      briefId,
      requestKey,
      ...start,
      ...describeStoredRequest(request, sourceIds),
    })
    .returning(statusColumns);
  if (!row) {
    throw new Error("Explanation attempt insert returned no row");
  }
  if (copied !== undefined) {
    await insertResult(tx, scope, attributed, row.id, copied);
    const disposition = ExplanationRequestDispositions.REUSED;
    return { ok: true, value: { ...row, disposition } };
  }
  const requiresCurrentWorker = mergedRequest || isLargeRequest(request.inputs);
  await addExplanationJob(
    tx,
    { id: row.id, requiresCurrentWorker },
    caller.origin,
    options.delaySeconds ?? 0,
  );
  return {
    ok: true,
    value: { ...row, disposition: ExplanationRequestDispositions.QUEUED },
  };
}
