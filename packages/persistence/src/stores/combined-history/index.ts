import { and, desc, eq } from "drizzle-orm";
import { internal, type AppDatabase } from "../../db/handle";
import { combinedObservation, combinedResult } from "../../schema/combined";
import { brief } from "../../schema/brief";
import { observeDiscussion } from "./observations";
import { resolveScope, assertPullRequestInScope } from "../scope";
import type { ScopeContext } from "../scope-context";
import { traceStore } from "../trace-store";
import {
  ObservationSchema,
  StoredResultSchema,
  type StoredCombinedResult,
} from "./schemas";
import { type CombinedHistory, type Observation } from "./types";

const MAX_OBSERVATIONS = 100;

export const RESULT_VERSION = 1;
const RESULT_LIMIT = 10;

export function createCombinedHistory(
  handle: AppDatabase,
  ctx: ScopeContext,
): CombinedHistory {
  const db = internal(handle);
  const scope = resolveScope(ctx);
  const history: CombinedHistory = {
    observeDiscussion(span, sources) {
      return observeDiscussion(db, scope, span, sources);
    },
    eraseSource(pullRequestId, reference) {
      return db.transaction(async (tx) => {
        await assertPullRequestInScope(tx, scope, pullRequestId);
        const scoped = scope.matchesChild(
          combinedObservation.installationId,
          combinedObservation.pullRequestId,
        );
        const removed = await tx
          .delete(combinedObservation)
          .where(
            and(
              scoped,
              eq(combinedObservation.pullRequestId, pullRequestId),
              eq(combinedObservation.sourceKey, reference),
            ),
          )
          .returning({ id: combinedObservation.id });
        if (removed.length) {
          // A restricted source can affect every claim on this PR.
          const own = scope.matchesChild(
            combinedResult.installationId,
            combinedResult.pullRequestId,
          );
          await tx
            .delete(combinedResult)
            .where(and(own, eq(combinedResult.pullRequestId, pullRequestId)));
        }
        return removed.length;
      });
    },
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
    async observations(target, check) {
      const scoped = scope.matchesChild(
        combinedObservation.installationId,
        combinedObservation.pullRequestId,
      );
      const rows = await db
        .select()
        .from(combinedObservation)
        .where(
          and(
            scoped,
            eq(combinedObservation.pullRequestId, target.pullRequestId),
            eq(combinedObservation.briefId, target.briefId),
          ),
        )
        .orderBy(desc(combinedObservation.id))
        .limit(MAX_OBSERVATIONS);
      const candidates = rows.flatMap((row): Observation[] => {
        const parsed = ObservationSchema.safeParse(JSON.parse(row.body));
        if (!parsed.success) {
          return [];
        }
        return [
          {
            ...parsed.data,
            version: row.sourceVersion,
            observedAt: row.createdAt,
          },
        ];
      });
      const access = await Promise.all(
        candidates.map(({ kind, reference, version }) =>
          check({ kind, reference, version }),
        ),
      );
      return candidates.filter((_, index) => access[index]);
    },
  };
  return traceStore("combinedHistory", history);
}
