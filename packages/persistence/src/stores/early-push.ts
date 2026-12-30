import { and, desc, eq, gt, lte, min, ne, sql } from "drizzle-orm";
import type { UpsertExecutor } from "./pull-request-upsert";
import type { RowScope } from "./scope";
import type { PullRequestRow } from "./tenant";
import { generation } from "../schema/generation";
import { pullRequest } from "../schema/pull-request";
import { GenerationKinds } from "../types";

/** How many of the repository's newest other pull requests are read. */
const OPENINGS_READ = 10;
/** One early push is chance; two in the openings read are a habit. */
const EARLY_PUSHES_EXPECTED_FROM = 2;

/** Seconds after a pull request's first push, start excluded. */
export interface EarlyPushWindow {
  readonly fromSeconds: number;
  readonly toSeconds: number;
}

/**
 * Whether the repository's newest pull requests tend to get another push
 * inside the window, as with a bot that commits to every new one.
 */
export async function expectsEarlyPush(
  executor: UpsertExecutor,
  scope: RowScope,
  opened: PullRequestRow,
  { fromSeconds, toSeconds }: EarlyPushWindow,
): Promise<boolean> {
  const newest = executor
    .select({ id: pullRequest.id })
    .from(pullRequest)
    .where(
      and(
        scope.matchesPullRequest(),
        eq(pullRequest.repoId, opened.repoId),
        ne(pullRequest.id, opened.id),
      ),
    )
    .orderBy(desc(pullRequest.prNumber))
    .limit(OPENINGS_READ)
    .as("newest");
  const isBrief = eq(generation.kind, GenerationKinds.BRIEF);
  const first = executor
    .select({
      pullRequestId: generation.pullRequestId,
      pushedAt: min(generation.createdAt).as("pushed_at"),
    })
    .from(newest)
    .innerJoin(generation, eq(generation.pullRequestId, newest.id))
    .where(isBrief)
    .groupBy(generation.pullRequestId)
    .as("first");

  const pushedEarly = await executor
    .select({ id: first.pullRequestId })
    .from(first)
    .innerJoin(
      generation,
      and(
        eq(generation.pullRequestId, first.pullRequestId),
        isBrief,
        gt(
          generation.createdAt,
          sql`${first.pushedAt} + make_interval(secs => ${fromSeconds})`,
        ),
        lte(
          generation.createdAt,
          sql`${first.pushedAt} + make_interval(secs => ${toSeconds})`,
        ),
      ),
    )
    .groupBy(first.pullRequestId)
    .limit(EARLY_PUSHES_EXPECTED_FROM);
  return pushedEarly.length === EARLY_PUSHES_EXPECTED_FROM;
}
