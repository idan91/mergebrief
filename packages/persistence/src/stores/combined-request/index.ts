import { isLegacyCombinedRoute } from "brief-core/combined-policy";
import { isDeepStrictEqual } from "node:util";
import { createHash } from "node:crypto";
import { and, desc, eq, exists, inArray, or, sql, isNull } from "drizzle-orm";
import type { Mutable } from "types/utils";
import {
  CombinedAttemptStates,
  CombinedRequestDispositions,
} from "types/combined";
import {
  internal,
  type AppDatabase,
  type AppDrizzle,
  type Tx,
} from "../../db/handle";
import { combinedAttempt, combinedResult } from "../../schema/combined";
import { pullRequest } from "../../schema/pull-request";
import { readPublicReason } from "../combined-completion/reasons";
import { CombinedCompletionReasons } from "../combined-completion/types";
import type { HistoryTarget } from "../combined-history/types";
import { checkRequest, readSourceIds } from "./eligibility";
import { addCombinedJob } from "../queue";
import { resolveScope, type RowScope } from "../scope";
import { safeParseScopeContext, type ScopeContext } from "../scope-context";
import { traceStore } from "../trace-store";
import {
  CombinedInputsSchema,
  INPUT_VERSION,
  StoredRequestSchema,
} from "./schemas";
import {
  CombinedRequestErrors,
  type CombinedStatus,
  type CombinedQueueOptions,
  type CombinedRequestInput,
  type CombinedRequests,
  type CombinedRequestResult,
  type StoredCombinedRequest,
} from "./types";

function deriveRequestKey(scope: RowScope, request: CombinedRequestInput) {
  const { pullRequestId, briefId, inputs } = request;
  // Initial and update permissions gate spending, not the identity of the answer.
  const { update: _update, ...dependencies } = inputs;
  // The original stored request had this exact route implicitly.
  if (dependencies.route && isLegacyCombinedRoute(dependencies.route)) {
    delete dependencies.route;
  }
  const sources = inputs.sources.map((source) => JSON.stringify(source));
  const identity = JSON.stringify({
    version: INPUT_VERSION,
    installationId: String(scope.installationId),
    ownerUserId: String(scope.ownerUserId),
    pullRequestId: String(pullRequestId),
    briefId: String(briefId),
    inputs: { ...dependencies, sources: sources.toSorted() },
  });
  return createHash("sha256").update(identity).digest("hex");
}

const statusColumns = {
  id: combinedAttempt.id,
  state: combinedAttempt.state,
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

  const parsed = StoredRequestSchema.safeParse(JSON.parse(row.inputs));
  if (!parsed.success) {
    return undefined;
  }
  const { grantId, expiresAt, inputs } = parsed.data;
  const { failure, completedAt, ...fields } = row;
  const reason = readPublicReason(failure);
  const request: Mutable<StoredCombinedRequest> = {
    ...fields,
    ctx: scope.ctx,
    repoSlug: row.repoSlug ?? undefined,
    grantId,
    sourceIds: parsed.data.sourceIds,
    credential: parsed.data.credential,
    expiresAt: new Date(expiresAt),
    inputs,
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

async function findEquivalent(
  tx: Tx,
  scope: RowScope,
  request: CombinedRequestInput,
  key: string,
) {
  const { pullRequestId, briefId } = request;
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
  const active = inArray(combinedAttempt.state, [
    CombinedAttemptStates.WAITING,
    CombinedAttemptStates.DISPATCHING,
    CombinedAttemptStates.VALIDATING,
    CombinedAttemptStates.UNCERTAIN,
  ]);
  const [row] = await tx
    .select(statusColumns)
    .from(combinedAttempt)
    .where(
      and(
        scoped,
        eq(combinedAttempt.pullRequestId, pullRequestId),
        eq(combinedAttempt.briefId, briefId),
        eq(combinedAttempt.requestKey, key),
        or(active, reusable),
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
        failure: CombinedCompletionReasons.STALE,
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
      const { id, state, startedAt, reason, finishedAt } = row;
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
      const parsed = CombinedInputsSchema.safeParse(input.inputs);
      if (!parsed.success) {
        return { ok: false, error: CombinedRequestErrors.INVALID };
      }
      const request = { ...input, inputs: parsed.data };
      return db.transaction((tx) => enqueueRequest(tx, scope, request));
    },
  };
  return traceStore("combinedRequests", requests);
}

async function enqueueRequest(
  tx: Tx,
  scope: RowScope,
  request: CombinedRequestInput,
): Promise<CombinedRequestResult> {
  const requestKey = deriveRequestKey(scope, request);
  const { pullRequestId, briefId, reviewerId, grantId, expiresAt, inputs } =
    request;
  const sourceIds = await checkRequest(tx, scope, request);
  if (typeof sourceIds === "string") {
    return { ok: false, error: sourceIds };
  }
  const existing = await findEquivalent(tx, scope, request, requestKey);
  if (existing) {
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
      reviewerId,
      requestKey,
      state: CombinedAttemptStates.WAITING,
      inputs: JSON.stringify({
        sourceIds,
        version: INPUT_VERSION,
        inputs,
        grantId: String(grantId),
        credential: {
          channel: request.credential.channel,
          id: String(request.credential.id),
        },
        expiresAt: expiresAt.toISOString(),
      }),
    })
    .returning(statusColumns);
  if (!row) {
    throw new Error("Combined attempt insert returned no row");
  }
  await addCombinedJob(tx, row.id);
  return {
    ok: true,
    value: { ...row, disposition: CombinedRequestDispositions.QUEUED },
  };
}
