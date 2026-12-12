// The pull requests an Operator tries a draft of the instance's trigger
// conditions against. Instance-wide, never behind a scope: the conditions are
// the instance's, so the Operator judges them on any installation's pushes.
// Open installation rows only, since a url-box row is never checked.
import { and, desc, eq, max } from "drizzle-orm";
import { PrStates, PullRequestSources } from "types/pull-requests";
import { type AppDatabase, internal } from "../db/handle";
import { generation } from "../schema/generation";
import { pullRequest } from "../schema/pull-request";
import { GenerationKinds, type InstallationId, type RepoId } from "../types";
import { traceStore } from "./trace-store";

/** One open installation pull request, with the stamps a check reads. */
export interface TryPullTarget {
  readonly installationId: InstallationId;
  readonly repoId: RepoId;
  readonly prNumber: number;
  /** The purgeable `owner/name` label; null until an event fills it. */
  readonly repoSlug: string | null;
  /** The purgeable title; null until an event fills it. */
  readonly title: string | null;
  readonly reviewRequestedMetAt: Date | null;
  readonly pathsMetDigest: string | null;
}

/** A pull request a push asked a brief of, and when that push last did. */
export interface RecentlyPushedPull extends TryPullTarget {
  readonly pushedAt: Date;
}

export interface TryPullStore {
  /** The open pull requests whose brief a push asked for most recently, newest first. */
  listRecentlyPushed(limit: number): Promise<RecentlyPushedPull[]>;
  /** The open installation row for the pull request; absent for none, or a url-box row alone. */
  find(repoId: RepoId, prNumber: number): Promise<TryPullTarget | undefined>;
}

const TARGET_COLUMNS = {
  installationId: pullRequest.installationId,
  repoId: pullRequest.repoId,
  prNumber: pullRequest.prNumber,
  repoSlug: pullRequest.repoSlug,
  title: pullRequest.title,
  reviewRequestedMetAt: pullRequest.reviewRequestedMetAt,
  pathsMetDigest: pullRequest.pathsMetDigest,
};

type TargetRow = Omit<TryPullTarget, "installationId"> & {
  readonly installationId: InstallationId | null;
};

/** The row as a target; the owner-shape CHECK gives every installation row an installation. */
function toTarget(row: TargetRow): TryPullTarget | undefined {
  const { installationId } = row;
  return installationId === null ? undefined : { ...row, installationId };
}

const OPEN_INSTALLATION_ROW = and(
  eq(pullRequest.source, PullRequestSources.INSTALLATION),
  eq(pullRequest.state, PrStates.OPEN),
);

export function createTryPullStore(handle: AppDatabase): TryPullStore {
  const db = internal(handle);
  return traceStore("tryPulls", {
    async listRecentlyPushed(limit) {
      const pushedAt = max(generation.triggeredAt);
      const rows = await db
        .select({ ...TARGET_COLUMNS, pushedAt })
        .from(pullRequest)
        .innerJoin(
          generation,
          and(
            eq(generation.pullRequestId, pullRequest.id),
            eq(generation.kind, GenerationKinds.BRIEF),
          ),
        )
        .where(OPEN_INSTALLATION_ROW)
        .groupBy(pullRequest.id)
        .orderBy(desc(pushedAt), desc(pullRequest.id))
        .limit(limit);
      return rows.flatMap(({ pushedAt: pushed, ...row }) => {
        const target = toTarget(row);
        return target === undefined || pushed === null
          ? []
          : [{ ...target, pushedAt: pushed }];
      });
    },
    async find(repoId, prNumber) {
      const [row] = await db
        .select(TARGET_COLUMNS)
        .from(pullRequest)
        .where(
          and(
            OPEN_INSTALLATION_ROW,
            eq(pullRequest.repoId, repoId),
            eq(pullRequest.prNumber, prNumber),
          ),
        )
        .orderBy(desc(pullRequest.updatedAt))
        .limit(1);
      return row === undefined ? undefined : toTarget(row);
    },
  });
}
