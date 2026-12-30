import { and, desc, eq, notExists, sql } from "drizzle-orm";
import { DiffSides } from "types/comments";
import type { ExplanationAnswer, ExplanationPassage } from "types/explanation";
import type { Tx } from "../../db/handle";
import {
  explanationAttempt,
  explanationResult,
} from "../../schema/explanation";
import { ExplanationOrigins } from "../../types";
import {
  buildResult,
  type ResultRequest,
} from "../explanation-completion/result";
import { RESULT_VERSION } from "../explanation-history";
import { StoredResultSchema } from "../explanation-history/schemas";
import type { RowScope } from "../scope";
import type { ExplanationInputs } from "./types";

/** Everything that decides the bytes a provider is sent and how its reply is read. */
function pickAnswerInputs(inputs: ExplanationInputs) {
  const { packetDigest, promptDigest, filterDigest } = inputs;
  const { configurationDigest, route, sources } = inputs;
  return {
    packetDigest,
    promptDigest,
    filterDigest,
    configurationDigest,
    route,
    sources,
  };
}

/** Equal packets carry equal blob ids, so each passage reads the same at the new commits. */
function moveAnswer(
  answer: ExplanationAnswer,
  { headSha, mergeBaseSha }: ExplanationInputs,
): ExplanationAnswer {
  const movePassage = (passage: ExplanationPassage): ExplanationPassage => ({
    ...passage,
    ref: passage.side === DiffSides.OLD ? mergeBaseSha : headSha,
  });
  const outcomes = answer.outcomes.map((outcome) => ({
    ...outcome,
    first: movePassage(outcome.first),
    related: outcome.related.map(movePassage),
  }));
  if (answer.smaller === undefined) {
    return { ...answer, outcomes };
  }
  const smaller = answer.smaller.map((change) => ({
    ...change,
    passage: movePassage(change.passage),
  }));
  return { ...answer, outcomes, smaller };
}

/**
 * The body to store for an automatic request that would send a provider the
 * bytes an earlier automatic one on this pull request already did. A Brief
 * with an attempt of its own was written again on purpose, so it gets none.
 */
export async function copyEqualAnswer(
  tx: Tx,
  scope: RowScope,
  request: ResultRequest,
): Promise<string | undefined> {
  const { pullRequestId, briefId, caller, inputs } = request;
  if (caller.origin !== ExplanationOrigins.AUTOMATIC) {
    return undefined;
  }
  const own = tx
    .select({ id: explanationAttempt.id })
    .from(explanationAttempt)
    .where(
      and(
        scope.matchesChild(
          explanationAttempt.installationId,
          explanationAttempt.pullRequestId,
        ),
        eq(explanationAttempt.briefId, briefId),
      ),
    );
  const answered = sql`${explanationAttempt.inputs}::jsonb -> 'inputs'`;
  const asked = JSON.stringify(pickAnswerInputs(inputs));
  const [row] = await tx
    .select({ body: explanationResult.body })
    .from(explanationResult)
    .innerJoin(
      explanationAttempt,
      eq(explanationAttempt.id, explanationResult.attemptId),
    )
    .where(
      and(
        scope.matchesChild(
          explanationResult.installationId,
          explanationResult.pullRequestId,
        ),
        eq(explanationResult.pullRequestId, pullRequestId),
        eq(explanationResult.bodyVersion, RESULT_VERSION),
        eq(explanationAttempt.origin, caller.origin),
        sql`${answered} @> ${asked}::jsonb`,
        sql`jsonb_array_length(${answered} -> 'sources') = ${inputs.sources.length}`,
        notExists(own),
      ),
    )
    .orderBy(desc(explanationResult.id))
    .limit(1);
  if (!row) {
    return undefined;
  }

  const stored = StoredResultSchema.safeParse(JSON.parse(row.body));
  if (!stored.success) {
    return undefined;
  }
  const answer = moveAnswer(stored.data.answer, inputs);
  const built = await buildResult(tx, scope, request, answer);
  return built.ok ? built.value : undefined;
}
