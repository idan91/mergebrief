import { isDeepStrictEqual } from "node:util";
import { createHash } from "node:crypto";
import { and, desc, eq, exists, inArray, or, sql, isNull } from "drizzle-orm";
import type { Mutable } from "types/utils";
import {
  CombinedAttemptStates,
  CombinedRequestDispositions,
  type CombinedAttemptState,
} from "types/combined";
import {
  internal,
  type AppDatabase,
  type AppDrizzle,
  type Tx,
} from "../../db/handle";
import { combinedAttempt, combinedResult } from "../../schema/combined";
import { pullRequest } from "../../schema/pull-request";
import { CombinedOrigins } from "../../types";
import { readPublicReason } from "../combined-completion/reasons";
import { CombinedCompletionReasons } from "../combined-completion/types";
import type { HistoryTarget } from "../combined-history/types";
import { checkRequest, readSourceIds } from "./eligibility";
import { addCombinedJob, promoteCombinedJob } from "../queue";
import { resolveScope, type RowScope } from "../scope";
import { safeParseScopeContext, type ScopeContext } from "../scope-context";
import { traceStore } from "../trace-store";
import { describeStoredRequest, readStoredRequest } from "./caller";
import { CombinedInputsSchema, INPUT_VERSION } from "./schemas";
import {
  CombinedRequestErrors,
  type AttributedCombinedRequest,
  type CombinedCaller,
  type CombinedStatus,
  type CombinedQueueOptions,
  type CombinedRequestDetails,
  type CombinedRequests,
  type CombinedRequestResult,
  type StoredCombinedRequest,
} from "./types";

function deriveRequestKey(scope: RowScope, request: CombinedRequestDetails) {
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
  inArray(combinedAttempt.state, [
    CombinedAttemptStates.DISPATCHING,
    CombinedAttemptStates.VALIDATING,
  ]),
  sql`${combinedAttempt.dispatchedAt} < clock_timestamp() - ${ABANDONED_AFTER}`,
);

const statusColumns = {
  id: combinedAttempt.id,
  state: sql<CombinedAttemptState>`case when ${isAbandoned} then ${CombinedAttemptStates.UNCERTAIN} else ${combinedAttempt.state} end`,
  startedAt: combinedAttempt.createdAt,
};

export async function readAttempt(
  db: AppDrizzle,
  scope: RowScope,
  id: bigint | HistoryTarget,
): Promise<StoredCombinedRequest | undefined> {
  const scoped = scope.matchesChild(
    combinedAttempt.installationId,
    combinedAttempt.pullRequestId,
  );
  const match =
    typeof id === "bigint"
      ? eq(combinedAttempt.id, id)
      : and(
          eq(combinedAttempt.pullRequestId, id.pullRequestId),
          eq(combinedAttempt.briefId, id.briefId),
        );
  const [row] = await db
    .select({
      ...statusColumns,
      failure: combinedAttempt.failure,
      completedAt: combinedAttempt.completedAt,
      requestKey: combinedAttempt.requestKey,
      origin: combinedAttempt.origin,
      reviewerId: combinedAttempt.reviewerId,
      pullRequestId: combinedAttempt.pullRequestId,
      briefId: combinedAttempt.briefId,
      inputs: combinedAttempt.inputs,
      repoId: pullRequest.repoId,
      repoSlug: pullRequest.repoSlug,
      prNumber: pullRequest.prNumber,
    })
    .from(combinedAttempt)
    .innerJoin(pullRequest, eq(pullRequest.id, combinedAttempt.pullRequestId))
    .where(and(scope.matchesPullRequest(), scoped, match))
    .orderBy(desc(combinedAttempt.id))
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
  const request: Mutable<StoredCombinedRequest> = {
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
export async function readCombinedJob(
  handle: AppDatabase,
  id: bigint,
): Promise<StoredCombinedRequest | undefined> {
  const db = internal(handle);
  const [parent] = await db
    .select({
      installationId: pullRequest.installationId,
      ownerUserId: pullRequest.ownerUserId,
    })
    .from(combinedAttempt)
    .innerJoin(pullRequest, eq(pullRequest.id, combinedAttempt.pullRequestId))
    .where(eq(combinedAttempt.id, id));
  const ctx = safeParseScopeContext(parent);
  if (!ctx.ok) {
    return undefined;
  }

  const requests = createCombinedRequests(handle, ctx.value);
  const request = await requests.read(id);
  if (request?.state !== CombinedAttemptStates.WAITING) {
    return undefined;
  }
  return request;
}

/** The worker refuses a request past its expiry, so one still waiting then has failed. */
function readOutcome({ state, reason, expiresAt }: StoredCombinedRequest) {
  const expired =
    state === CombinedAttemptStates.WAITING &&
    expiresAt.getTime() <= Date.now();
  return expired
    ? {
        state: CombinedAttemptStates.FAILED,
        reason: CombinedCompletionReasons.TIMEOUT,
      }
    : { state, reason };
}

const RUNNING_STATES = [
  CombinedAttemptStates.WAITING,
  CombinedAttemptStates.DISPATCHING,
  CombinedAttemptStates.VALIDATING,
];

/** An uncertain run may have been charged, so only a reviewer's own click pays for another. */
function listJoinable({ origin }: CombinedCaller) {
  return origin === CombinedOrigins.REVIEWER
    ? RUNNING_STATES
    : [...RUNNING_STATES, CombinedAttemptStates.UNCERTAIN];
}

async function findEquivalent(
  tx: Tx,
  scope: RowScope,
  request: AttributedCombinedRequest,
  key: string,
) {
  const { pullRequestId, briefId, caller } = request;
  const scoped = scope.matchesChild(
    combinedAttempt.installationId,
    combinedAttempt.pullRequestId,
  );
  const retained = tx
    .select({ id: combinedResult.id })
    .from(combinedResult)
    .where(
      and(
        scope.matchesChild(
          combinedResult.installationId,
          combinedResult.pullRequestId,
        ),
        eq(combinedResult.pullRequestId, pullRequestId),
        eq(combinedResult.briefId, briefId),
        eq(combinedResult.attemptId, combinedAttempt.id),
      ),
    );
  const reusable = and(
    eq(combinedAttempt.state, CombinedAttemptStates.COMPLETED),
    exists(retained),
  );
  const joinable = inArray(combinedAttempt.state, listJoinable(caller));
  await tx
    .update(combinedAttempt)
    .set({
      state: CombinedAttemptStates.UNCERTAIN,
      completedAt: sql`clock_timestamp()`,
    })
    .where(
      and(
        scoped,
        eq(combinedAttempt.briefId, briefId),
        eq(combinedAttempt.requestKey, key),
        isAbandoned,
      ),
    );
  const [row] = await tx
    .select(statusColumns)
    .from(combinedAttempt)
    .where(
      and(
        scoped,
        eq(combinedAttempt.pullRequestId, pullRequestId),
        eq(combinedAttempt.briefId, briefId),
        eq(combinedAttempt.requestKey, key),
        or(joinable, reusable),
      ),
    )
    .orderBy(desc(combinedAttempt.id))
    .limit(1);
  if (row?.state === CombinedAttemptStates.WAITING) {
    // A worker can exit during the count. Only a fresh confirmed request may
    // replace expired work, and never after a generation was dispatched.
    const queued = await readAttempt(tx, scope, row.id);
    if (!queued) {
      return row;
    }
    const [expired] = await tx
      .update(combinedAttempt)
      .set({
        state: CombinedAttemptStates.FAILED,
        runId: null,
        failure: CombinedCompletionReasons.TIMEOUT,
        completedAt: sql`clock_timestamp()`,
      })
      .where(
        and(
          scoped,
          eq(combinedAttempt.id, row.id),
          eq(combinedAttempt.state, CombinedAttemptStates.WAITING),
          isNull(combinedAttempt.dispatchedAt),
          sql`clock_timestamp() >= ${queued.expiresAt.toISOString()}::timestamptz`,
        ),
      )
      .returning({ id: combinedAttempt.id });
    if (expired) {
      return undefined;
    }
  }
  return row;
}

export function createCombinedRequests(
  handle: AppDatabase,
  ctx: ScopeContext,
  options?: CombinedQueueOptions,
): CombinedRequests {
  const db = internal(handle);
  const scope = resolveScope(ctx);
  const requests: CombinedRequests = {
    read(id) {
      return readAttempt(db, scope, id);
    },
    async status(target, selection, check) {
      const row = await readAttempt(
        db,
        scope,
        typeof selection === "bigint" ? selection : target,
      );
      if (
        typeof selection !== "bigint" &&
        (row?.inputs.briefDigest !== selection.briefDigest ||
          row.state === CombinedAttemptStates.COMPLETED)
      ) {
        return undefined;
      }
      if (!row) {
        return undefined;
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
      const { state, reason } = readOutcome(row);
      const status: Mutable<CombinedStatus> = { id, state, startedAt };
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
        return { ok: false, error: CombinedRequestErrors.DISABLED };
      }
      const { pullRequestId, briefId, inputs, expiresAt } = input;
      const { reviewerId, grantId, credential } = input;
      const origin = CombinedOrigins.REVIEWER;
      const request = {
        pullRequestId,
        briefId,
        expiresAt,
        inputs,
        caller: { origin, reviewerId, grantId, credential },
      };
      return db.transaction((tx) => enqueueRequest(tx, scope, request));
    },
  };
  return traceStore("combinedRequests", requests);
}

/** Every origin shares the queue, so equal inputs meet in one attempt. */
export async function enqueueRequest(
  tx: Tx,
  scope: RowScope,
  unchecked: AttributedCombinedRequest,
  delaySeconds = 0,
): Promise<CombinedRequestResult> {
  // The key hashes the parsed document, whose key order the schema fixes.
  const parsed = CombinedInputsSchema.safeParse(unchecked.inputs);
  if (!parsed.success) {
    return { ok: false, error: CombinedRequestErrors.INVALID };
  }
  const request = { ...unchecked, inputs: parsed.data };
  const requestKey = deriveRequestKey(scope, request);
  const { pullRequestId, briefId, caller } = request;
  const sourceIds = await checkRequest(tx, scope, request);
  if (typeof sourceIds === "string") {
    return { ok: false, error: sourceIds };
  }
  const existing = await findEquivalent(tx, scope, request, requestKey);
  if (existing) {
    const asked = caller.origin === CombinedOrigins.REVIEWER;
    if (asked && existing.state === CombinedAttemptStates.WAITING) {
      await promoteCombinedJob(tx, existing.id);
    }
    const disposition =
      existing.state === CombinedAttemptStates.COMPLETED
        ? CombinedRequestDispositions.REUSED
        : CombinedRequestDispositions.JOINED;
    return { ok: true, value: { ...existing, disposition } };
  }

  const [row] = await tx
    .insert(combinedAttempt)
    .values({
      installationId: scope.installationId,
      pullRequestId,
      briefId,
      requestKey,
      state: CombinedAttemptStates.WAITING,
      ...describeStoredRequest(request, sourceIds),
    })
    .returning(statusColumns);
  if (!row) {
    throw new Error("Combined attempt insert returned no row");
  }
  await addCombinedJob(tx, row.id, caller.origin, delaySeconds);
  return {
    ok: true,
    value: { ...row, disposition: CombinedRequestDispositions.QUEUED },
  };
}
