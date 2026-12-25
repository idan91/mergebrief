import type { ChangeGroup, StoredGrouping } from "brief-core/types";
import type { PlannedGroupsResponse } from "contract";
import {
  createArtifactStore,
  createGenerationPartStore,
  createGenerationProjection,
  type AppDatabase,
} from "persistence";
import type { PullRequestAccess } from "../../../../access/types";
import { readRunProgress } from "./logic/run-progress";
import type { PlannedGroupsQuery } from "./schemas";
import type { ReadArtifactResult } from "./types";

/**
 * The grouping a running first brief is written from. A head that is not the
 * newest, an attempt that has planned nothing yet and a pull request that
 * already has a brief all answer nothing.
 */
async function findPlannedGrouping(
  handle: AppDatabase,
  access: PullRequestAccess,
  headSha: string,
): Promise<StoredGrouping | undefined> {
  const { row, rowScope } = access;
  const { briefs } = createArtifactStore(handle, rowScope);
  const generations = createGenerationProjection(handle, rowScope);
  const [storedBriefs, newestGenerations] = await Promise.all([
    briefs.latestForPullRequests([row.id]),
    generations.latestBriefForPullRequests([row.id]),
  ]);

  const newest = newestGenerations.get(row.id);
  const awaitsFirstBrief =
    newest?.headSha === headSha && !storedBriefs.has(row.id);
  if (!awaitsFirstBrief) {
    return undefined;
  }

  const progress = await readRunProgress(generations, newest);
  if (progress?.parts === undefined) {
    return undefined;
  }
  const parts = createGenerationPartStore(handle, rowScope);
  return parts.readGrouping({ pullRequestId: row.id, headSha });
}

/** The brief keeps a reading order only when it names every group once; so does this. */
function orderGroups(grouping: StoredGrouping): readonly ChangeGroup[] {
  const { changeGroups, readingOrder = [] } = grouping;
  const groupsById = new Map(changeGroups.map((group) => [group.id, group]));
  const ordered = new Set(
    readingOrder.flatMap((step) => groupsById.get(step.groupId) ?? []),
  );
  const isPermutation =
    readingOrder.length === changeGroups.length &&
    ordered.size === changeGroups.length;
  return isPermutation ? [...ordered] : changeGroups;
}

/** The planned groups' titles and summaries, and nothing else the grouping holds. */
export async function readPlannedGroups(
  handle: AppDatabase,
  access: PullRequestAccess,
  query: PlannedGroupsQuery,
): Promise<ReadArtifactResult> {
  const grouping = await findPlannedGrouping(handle, access, query.head);
  const reply: PlannedGroupsResponse =
    grouping === undefined
      ? {}
      : {
          groups: orderGroups(grouping).map(({ id, title, summary }) => ({
            id,
            title,
            summary,
          })),
        };
  return { ok: true, value: JSON.stringify(reply) };
}
