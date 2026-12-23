import { and, desc, eq } from "drizzle-orm";
import { internal, type AppDatabase } from "../../db/handle";
import { combinedResult } from "../../schema/combined";
import { brief } from "../../schema/brief";
import { resolveScope } from "../scope";
import type { ScopeContext } from "../scope-context";
import { traceStore } from "../trace-store";
import { StoredResultSchema, type StoredCombinedResult } from "./schemas";
import type { CombinedHistory } from "./types";

export const RESULT_VERSION = 2;
const RESULT_LIMIT = 10;

export function createCombinedHistory(
  handle: AppDatabase,
  ctx: ScopeContext,
): CombinedHistory {
  const db = internal(handle);
  const scope = resolveScope(ctx);
  const history: CombinedHistory = {
    async results(target, check) {
      const scoped = scope.matchesChild(
        combinedResult.installationId,
        combinedResult.pullRequestId,
      );
      const rows = await db
        .select({
          row: combinedResult,
          baseSha: brief.baseSha,
          headSha: brief.headSha,
          headIndex: brief.headIndex,
        })
        .from(combinedResult)
        .innerJoin(brief, eq(brief.id, combinedResult.briefId))
        .where(
          and(
            scoped,
            eq(combinedResult.pullRequestId, target.pullRequestId),
            eq(combinedResult.briefId, target.briefId),
            eq(combinedResult.bodyVersion, RESULT_VERSION),
          ),
        )
        .orderBy(desc(combinedResult.id))
        .limit(RESULT_LIMIT);
      const answers = await Promise.all(
        rows.map(
          async ({
            row,
            ...revision
          }): Promise<StoredCombinedResult | undefined> => {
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
  return traceStore("combinedHistory", history);
}
