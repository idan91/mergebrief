import type { Logger } from "logging";
import type {
  AppDatabase,
  BriefRowId,
  ExplanationRoute,
  PullRequestRowId,
  RepoId,
  ScopeContext,
} from "persistence";
import type { ConsumeExplanation } from "../explanation";
import type { ExplanationReader } from "../explanation-consumer/types";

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

/** The time an explanation written with its Brief may take. */
export interface BriefExplanationLimit {
  /** Aborts once the time is up, or the run around it is stopped. */
  readonly signal: AbortSignal;
  /** Allows this long from the start, when that is longer. Gives the new deadline, in epoch milliseconds. */
  extendTo(limitMs: number): number;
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
    limit: BriefExplanationLimit,
    observe?: (status: "reused" | "joined" | "refused" | "failed") => void,
  ): Promise<void>;
  /** Leaves the explanation to a job of its own, behind every waiting Brief. */
  queue(brief: StoredBriefTarget, log: Logger): Promise<void>;
}

export interface BriefExplainerOptions {
  readonly handle: AppDatabase;
  readonly route: ExplanationRoute;
  /** The repository as the App reads it; absent once the installation no longer covers it. */
  readonly openReader: (
    brief: StoredBriefTarget,
  ) => Promise<ExplanationReader | undefined>;
  readonly consume: ConsumeExplanation;
}
