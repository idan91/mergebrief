import type { Logger } from "logging";
import type {
  AppDatabase,
  BriefRowId,
  CombinedRoute,
  PullRequestRowId,
  RepoId,
  ScopeContext,
} from "persistence";
import type { CombinedReader } from "../combined-consumer/types";

/** A stored Brief whose run is over. */
export interface FinishedBrief {
  readonly ctx: ScopeContext;
  readonly pullRequestId: PullRequestRowId;
  readonly briefId: BriefRowId;
  readonly repoId: RepoId;
  readonly repoSlug: string;
  readonly prNumber: number;
  readonly baseSha: string;
  readonly headSha: string;
}

/** Settles whatever happens and never rejects, so it cannot fail or retry the Brief's job. */
export type ExplainBrief = (brief: FinishedBrief, log: Logger) => Promise<void>;

export interface BriefExplainerOptions {
  readonly handle: AppDatabase;
  readonly route: CombinedRoute;
  /** The repository as the App reads it; absent once the installation no longer covers it. */
  readonly openReader: (
    brief: FinishedBrief,
  ) => Promise<CombinedReader | undefined>;
}
