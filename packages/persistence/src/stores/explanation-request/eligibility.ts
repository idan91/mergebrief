import { createHash } from "node:crypto";
import { and, eq, inArray, sql } from "drizzle-orm";
import { PrStates } from "types/pull-requests";
import type { AppDrizzle, Tx } from "../../db/handle";
import { brief } from "../../schema/brief";
import { explanationObservation } from "../../schema/explanation";
import { githubGrant } from "../../schema/github-grant";
import { pullRequest } from "../../schema/pull-request";
import { ExplanationOrigins } from "../../types";
import { ObservationSchema } from "../explanation-history/schemas";
import { readCurrentBriefHead } from "../generation";
import type { RowScope } from "../scope";
import {
  ExplanationRequestErrors,
  type AttributedExplanationRequest,
  type CheckedExplanationRequest,
  type ExplanationCaller,
  type ExplanationRequestDetails,
  type ExplanationRequestError,
} from "./types";

/** The Brief the request was built from, locked so neither it nor its text can change. */
export async function matchesBrief(
  tx: Tx,
  scope: RowScope,
  request: Pick<
    ExplanationRequestDetails,
    "pullRequestId" | "briefId" | "inputs"
  >,
): Promise<boolean> {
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
  db: AppDrizzle,
  scope: RowScope,
  request: ExplanationRequestDetails,
  options: { readonly lock?: boolean } = {},
): Promise<string[] | undefined> {
  const { pullRequestId, briefId, inputs } = request;
  const scoped = scope.matchesChild(
    explanationObservation.installationId,
    explanationObservation.pullRequestId,
  );
  const versions = inputs.sources.map((source) => source.version);
  const stored = db
    .select({
      id: explanationObservation.id,
      version: explanationObservation.sourceVersion,
      body: explanationObservation.body,
    })
    .from(explanationObservation)
    .where(
      and(
        scoped,
        eq(explanationObservation.pullRequestId, pullRequestId),
        eq(explanationObservation.briefId, briefId),
        inArray(explanationObservation.sourceVersion, versions),
      ),
    );
  const rows = await (options.lock ? stored.for("share") : stored);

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
  caller: ExplanationCaller,
): Promise<{ readonly expires?: Date } | undefined> {
  if (caller.origin === ExplanationOrigins.AUTOMATIC) {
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
  request: AttributedExplanationRequest,
  requireLiveRevision = false,
): Promise<ExplanationRequestError | CheckedExplanationRequest> {
  const { pullRequestId, caller, inputs, expiresAt } = request;
  // Serialize producers across reviewers and fence concurrent webhook updates.
  const [parent] = await tx
    .select({
      state: pullRequest.state,
      repoSlug: pullRequest.repoSlug,
      baseSha: pullRequest.baseSha,
      headSha: pullRequest.githubHeadSha,
      unreachable: pullRequest.githubUnreachableAt,
    })
    .from(pullRequest)
    .where(and(scope.matchesPullRequest(), eq(pullRequest.id, pullRequestId)))
    .for("update");
  if (!parent) {
    return ExplanationRequestErrors.DENIED;
  }

  const authority = await lockAuthority(tx, scope, caller);
  if (!authority) {
    return ExplanationRequestErrors.DENIED;
  }

  const open = parent.state === PrStates.OPEN;
  // The last generated Brief may predate the merged commit.
  const allowProjection = open && !requireLiveRevision;
  const useProjection = allowProjection && parent.headSha === null;
  const head = useProjection
    ? (await readCurrentBriefHead(tx, scope, pullRequestId))?.row.headSha
    : parent.headSha;
  const requireBaseMatch = parent.baseSha !== null || !allowProjection;
  const mergedRequest =
    parent.state === PrStates.MERGED &&
    caller.origin === ExplanationOrigins.REVIEWER;
  const eligible = open || mergedRequest;
  const stale =
    !eligible ||
    parent.unreachable !== null ||
    head !== inputs.headSha ||
    (requireBaseMatch && parent.baseSha !== inputs.baseSha);
  if (stale) {
    return ExplanationRequestErrors.STALE;
  }
  if (!(await matchesBrief(tx, scope, request))) {
    return ExplanationRequestErrors.STALE;
  }
  const ids = await readSourceIds(tx, scope, request, { lock: true });
  if (!ids) {
    return ExplanationRequestErrors.STALE;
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
    return ExplanationRequestErrors.DENIED;
  }
  const fresh = expiresAt > clock.now;
  if (!fresh) {
    return ExplanationRequestErrors.STALE;
  }
  return {
    sourceIds: ids,
    merged: mergedRequest,
    repoSlug: parent.repoSlug ?? undefined,
  };
}
