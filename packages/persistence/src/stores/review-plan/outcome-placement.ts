import { createHash } from "node:crypto";
import { and, desc, eq, isNull } from "drizzle-orm";
import {
  DiffSides,
  type ExplanationPassage,
  type ReviewPlanPlacement,
  type ReviewPlanTarget,
} from "types";
import type { Tx } from "../../db/handle";
import { brief } from "../../schema/brief";
import { explanationResult } from "../../schema/explanation";
import { pullRequest } from "../../schema/pull-request";
import type { BriefRowId } from "../../types";
import { RESULT_VERSION } from "../explanation-history";
import { StoredResultSchema } from "../explanation-history/schemas";
import type { RowScope } from "../scope";

function formatPassageReference(passage: ExplanationPassage) {
  const { ref, path, side, hunk, startId, endId, startLine, endLine } = passage;
  const coordinates = [
    ref,
    path,
    side,
    hunk,
    startId,
    endId,
    startLine,
    endLine,
  ];
  return `passage:${JSON.stringify(coordinates)}`;
}

// Authorisation can involve remote reads. Recheck the winning result and
// the Brief generation under the session write transaction.
async function lockCurrentResult(tx: Tx, scope: RowScope, briefId: BriefRowId) {
  const [row] = await tx
    .select({
      id: explanationResult.id,
      version: explanationResult.bodyVersion,
      body: explanationResult.body,
      briefBody: brief.body,
      baseSha: brief.baseSha,
      headSha: brief.headSha,
      headIndex: brief.headIndex,
    })
    .from(explanationResult)
    .innerJoin(brief, eq(brief.id, explanationResult.briefId))
    .innerJoin(pullRequest, eq(pullRequest.id, brief.pullRequestId))
    .where(
      and(
        scope.matchesPullRequest(),
        scope.matchesChild(brief.installationId, brief.pullRequestId),
        scope.matchesChild(
          explanationResult.installationId,
          explanationResult.pullRequestId,
        ),
        eq(brief.id, briefId),
        eq(explanationResult.pullRequestId, pullRequest.id),
        eq(pullRequest.baseSha, brief.baseSha),
        eq(pullRequest.githubHeadSha, brief.headSha),
        isNull(pullRequest.githubUnreachableAt),
      ),
    )
    .orderBy(desc(explanationResult.id))
    .limit(1)
    .for("share");
  return row;
}

export async function readOutcomePlacement(
  tx: Tx,
  scope: RowScope,
  briefId: BriefRowId,
  target: ReviewPlanTarget,
  authorizedResultId: string | undefined,
): Promise<ReviewPlanPlacement | undefined> {
  if (!authorizedResultId) {
    return undefined;
  }
  const row = await lockCurrentResult(tx, scope, briefId);
  if (
    !row ||
    row.version !== RESULT_VERSION ||
    String(row.id) !== authorizedResultId
  ) {
    return undefined;
  }
  const result = StoredResultSchema.safeParse(JSON.parse(row.body));
  const hash = createHash("sha256").update(row.briefBody);
  const digest = hash.digest("hex");
  if (!result.success || result.data.briefDigest !== digest) {
    return undefined;
  }
  const matches = result.data.answer.outcomes.filter(
    (item) => `${authorizedResultId}:${item.id}` === target.id,
  );
  const [outcome] = matches;
  if (!outcome || matches.length !== 1) {
    return undefined;
  }
  const { baseSha, headSha, headIndex } = row;
  const passages = [outcome.first, ...outcome.related];
  for (const passage of passages) {
    const expected =
      passage.side === DiffSides.OLD ? result.data.mergeBaseSha : headSha;
    if (passage.ref !== expected) {
      return undefined;
    }
  }
  return {
    revision: { baseSha, headSha, headIndex },
    target,
    evidence: passages.map(formatPassageReference),
    assumptions: outcome.gaps,
  };
}
