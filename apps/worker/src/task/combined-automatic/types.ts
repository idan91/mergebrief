import type { Logger } from "logging";
import type {
  AppDatabase,
  BriefRowId,
  CombinedRoute,
  PullRequestRowId,
  RepoId,
  ScopeContext,
} from "persistence";
import type { ConsumeCombined } from "../combined";
import type { CombinedReader } from "../combined-consumer/types";

/** A stored Brief, as its explanation reads it. */
export interface StoredBriefTarget {
  readonly ctx: ScopeContext;
  readonly pullRequestId: PullRequestRowId;
  readonly briefId: BriefRowId;
  readonly repoId: RepoId;
  readonly repoSlug: string;
  readonly prNumber: number;
  readonly baseSha: string;
  readonly headSha: string;
}

/** No method rejects, so none can fail or retry the Brief's job. */
export interface BriefExplainer {
  /** Whether the Operator asks for an explanation with every Brief of the repository. Read from the database alone. */
  isOwed(
    pullRequest: Pick<StoredBriefTarget, "ctx" | "repoId">,
    log: Logger,
  ): Promise<boolean>;
  /** Writes the explanation now, in this process; settles once its attempt ended or was refused. */
  write(
    brief: StoredBriefTarget,
    log: Logger,
    signal: AbortSignal,
  ): Promise<void>;
  /** Leaves the explanation to a job of its own, behind every waiting Brief. */
  queue(brief: StoredBriefTarget, log: Logger): Promise<void>;
}

export interface BriefExplainerOptions {
  readonly handle: AppDatabase;
  readonly route: CombinedRoute;
  /** The repository as the App reads it; absent once the installation no longer covers it. */
  readonly openReader: (
    brief: StoredBriefTarget,
  ) => Promise<CombinedReader | undefined>;
  readonly consume: ConsumeCombined;
}
