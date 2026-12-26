import { createHash } from "node:crypto";
import { and, eq, inArray, sql } from "drizzle-orm";
import { PrStates } from "types/pull-requests";
import type { AppDrizzle, Tx } from "../../db/handle";
import { brief } from "../../schema/brief";
import { combinedObservation } from "../../schema/combined";
import { githubGrant } from "../../schema/github-grant";
import { pullRequest } from "../../schema/pull-request";
import { CombinedOrigins } from "../../types";
import { ObservationSchema } from "../combined-history/schemas";
import { readCurrentBriefHead } from "../generation";
import type { RowScope } from "../scope";
import {
  CombinedRequestErrors,
  type AttributedCombinedRequest,
  type CombinedCaller,
  type CombinedRequestDetails,
  type CombinedRequestError,
} from "./types";

async function matchesBrief(
  tx: Tx,
  scope: RowScope,
  request: CombinedRequestDetails,
) {
  const { pullRequestId, briefId, inputs } = request;
  const scoped = scope.matchesChild(brief.installationId, brief.pullRequestId);
  const [row] = await tx
    .select({ body: brief.body })
    .from(brief)
    .where(
      and(
        scoped,
        eq(brief.pullRequestId, pullRequestId),
        eq(brief.id, briefId),
        eq(brief.baseSha, inputs.baseSha),
        eq(brief.headSha, inputs.headSha),
      ),
    )
    .for("share");
  if (!row) {
    return false;
  }

  const digest = createHash("sha256").update(row.body).digest("hex");
  const matches = digest === inputs.briefDigest;
  return matches;
}

export async function readSourceIds(
  tx: AppDrizzle,
  scope: RowScope,
  request: CombinedRequestDetails,
): Promise<string[] | undefined> {
  const { pullRequestId, briefId, inputs } = request;
  const scoped = scope.matchesChild(
    combinedObservation.installationId,
    combinedObservation.pullRequestId,
  );
  const versions = inputs.sources.map((source) => source.version);
  const rows = await tx
    .select({
      id: combinedObservation.id,
      version: combinedObservation.sourceVersion,
      body: combinedObservation.body,
    })
    .from(combinedObservation)
    .where(
      and(
        scoped,
        eq(combinedObservation.pullRequestId, pullRequestId),
        eq(combinedObservation.briefId, briefId),
        inArray(combinedObservation.sourceVersion, versions),
      ),
    )
    .for("share");

  const seen = new Map<string, string>();
  for (const row of rows) {
    const parsed = ObservationSchema.safeParse(JSON.parse(row.body));
    if (!parsed.success) {
      continue;
    }
    const { kind, reference } = parsed.data;
    seen.set(JSON.stringify([kind, reference, row.version]), String(row.id));
  }
  const ids: string[] = [];
  for (const { kind, reference, version } of inputs.sources) {
    const key = JSON.stringify([kind, reference, version]);
    const id = seen.get(key);
    if (!id) {
      return undefined;
    }
    seen.delete(key);
    ids.push(id);
  }
  return ids;
}

/** When the caller's own authority lapses. The policy behind an automatic request has no end date. */
async function lockAuthority(
  tx: Tx,
  scope: RowScope,
  caller: CombinedCaller,
): Promise<{ readonly expires?: Date } | undefined> {
  if (caller.origin === CombinedOrigins.AUTOMATIC) {
    return scope.installationId === null ? undefined : {};
  }
  const { grantId, reviewerId } = caller;
  const [grant] = await tx
    .select({ expires: githubGrant.refreshExpiresAt })
    .from(githubGrant)
    .where(and(eq(githubGrant.id, grantId), eq(githubGrant.userId, reviewerId)))
    .for("share");
  return grant;
}

export async function checkRequest(
  tx: Tx,
  scope: RowScope,
  request: AttributedCombinedRequest,
): Promise<CombinedRequestError | string[]> {
  const { pullRequestId, caller, inputs, expiresAt } = request;
  // Serialize producers across reviewers and fence concurrent webhook updates.
  const [parent] = await tx
    .select({
      state: pullRequest.state,
      baseSha: pullRequest.baseSha,
      headSha: pullRequest.githubHeadSha,
      unreachable: pullRequest.githubUnreachableAt,
    })
    .from(pullRequest)
    .where(and(scope.matchesPullRequest(), eq(pullRequest.id, pullRequestId)))
    .for("update");
  if (!parent) {
    return CombinedRequestErrors.DENIED;
  }

  const authority = await lockAuthority(tx, scope, caller);
  if (!authority) {
    return CombinedRequestErrors.DENIED;
  }

  const head =
    parent.headSha ??
    (await readCurrentBriefHead(tx, scope, pullRequestId))?.row.headSha;
  const stale =
    parent.state !== PrStates.OPEN ||
    parent.unreachable !== null ||
    head !== inputs.headSha ||
    (parent.baseSha !== null && parent.baseSha !== inputs.baseSha);
  if (stale) {
    return CombinedRequestErrors.STALE;
  }
  if (!(await matchesBrief(tx, scope, request))) {
    return CombinedRequestErrors.STALE;
  }
  const ids = await readSourceIds(tx, scope, request);
  if (!ids) {
    return CombinedRequestErrors.STALE;
  }

  const [clock] = await tx
    .select({
      now: sql<Date>`clock_timestamp()`.mapWith(
        (value: Date | string) => new Date(value),
      ),
    })
    .from(pullRequest)
    .where(and(scope.matchesPullRequest(), eq(pullRequest.id, pullRequestId)));
  const { expires } = authority;
  const lapsed = expires !== undefined && clock && expires <= clock.now;
  if (!clock || lapsed) {
    return CombinedRequestErrors.DENIED;
  }
  const fresh = expiresAt > clock.now;
  if (!fresh) {
    return CombinedRequestErrors.STALE;
  }
  return ids;
}
