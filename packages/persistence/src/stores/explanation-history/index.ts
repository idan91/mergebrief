import { and, desc, eq } from "drizzle-orm";
import { internal, type AppDatabase } from "../../db/handle";
import { explanationResult } from "../../schema/explanation";
import { brief } from "../../schema/brief";
import { resolveScope } from "../scope";
import type { ScopeContext } from "../scope-context";
import { traceStore } from "../trace-store";
import { StoredResultSchema, type StoredExplanationResult } from "./schemas";
import type { ExplanationHistory } from "./types";

export const RESULT_VERSION = 2;
const RESULT_LIMIT = 10;

export function createExplanationHistory(
  handle: AppDatabase,
  ctx: ScopeContext,
): ExplanationHistory {
  const db = internal(handle);
  const scope = resolveScope(ctx);
  const history: ExplanationHistory = {
    async results(target, check) {
      const scoped = scope.matchesChild(
        explanationResult.installationId,
        explanationResult.pullRequestId,
      );
      const rows = await db
        .select({
          row: explanationResult,
          baseSha: brief.baseSha,
          headSha: brief.headSha,
          headIndex: brief.headIndex,
        })
        .from(explanationResult)
        .innerJoin(brief, eq(brief.id, explanationResult.briefId))
        .where(
          and(
            scoped,
            eq(explanationResult.pullRequestId, target.pullRequestId),
            eq(explanationResult.briefId, target.briefId),
            eq(explanationResult.bodyVersion, RESULT_VERSION),
          ),
        )
        .orderBy(desc(explanationResult.id))
        .limit(RESULT_LIMIT);
      const answers = await Promise.all(
        rows.map(
          async ({
            row,
            ...revision
          }): Promise<StoredExplanationResult | undefined> => {
            const parsed = StoredResultSchema.safeParse(JSON.parse(row.body));
            if (!parsed.success) {
              return undefined;
            }
            const decisions = await Promise.all(parsed.data.sources.map(check));
            if (!decisions.every(Boolean)) {
              return undefined;
            }
            return {
              id: String(row.id),
              generatedAt: row.createdAt.toISOString(),
              ...revision,
              ...parsed.data,
            };
          },
        ),
      );
      return answers.filter((answer) => answer !== undefined);
    },
  };
  return traceStore("explanationHistory", history);
}
