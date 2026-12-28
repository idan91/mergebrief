import type { RepoId } from "persistence";
import type { RepoIdentity } from "brief-core/pr-stack";
import type { ValueOf } from "types/utils";

export interface PullRequestRef {
  readonly owner: string;
  readonly repo: string;
  readonly prNumber: number;
}

export interface CompareDiffRef {
  readonly signal?: AbortSignal;
  readonly owner: string;
  readonly repo: string;
  /** The span endpoints, any two refs (SHAs/branches) GitHub can compare. */
  readonly base: string;
  readonly head: string;
}

/** A compare span whose diff is checked whole before a caller trusts it. */
export interface CheckedCompareDiffRef extends CompareDiffRef {
  /** The span's changed-file count when known: one `diff --git` header per file. */
  readonly expectedFileCount?: number;
  /** No attempt starts, and none runs on, past this long after the first. */
  readonly deadlineMs?: number;
}

export interface PullRequestInfo {
  /** The base repo's immutable numeric id, the row key the doors upsert by. */
  readonly repoId: RepoId;
  /** The account holding the base repo, which `allowed.accounts` matches; absent when GitHub names none. */
  readonly repoOwnerId?: bigint;
  /** The base repo's `owner/name` as GitHub verified it (rename-proof-ish). */
  readonly repoFullName: string;
  /** The base repository is private and not internal, as the webhooks read it. */
  readonly repoPrivate: boolean;
  readonly headSha: string;
  /** Head branch name, as GitHub reports it. */
  readonly headRef: string;
  readonly baseSha: string;
  /** Base branch name; omitted when GitHub sends none or empty. */
  readonly baseRef?: string;
  /** GitHub PR state (`open` / `closed`). */
  readonly state: string;
  readonly draft: boolean;
  /** Whether the PR has been merged (a merged PR's `state` is `closed`). */
  readonly merged: boolean;
  readonly title: string;
  /** PR description body; GitHub sends null for an empty description. */
  readonly body: string;
  /** The PR's html page URL (generation metadata, never fetched from). */
  readonly htmlUrl: string;
  /** Number of commits on the PR at this head. */
  readonly commitCount: number;
  /** GitHub's `changed_files`: the files the head changes against the base. */
  readonly changedFiles: number;
  /** GitHub's `additions`: the lines the head adds against the base. */
  readonly additions: number;
  /** GitHub's `deletions`: the lines the head removes against the base. */
  readonly deletions: number;
  /** The label names the pull request carries, as GitHub spells them. */
  readonly labels: readonly string[];
  /** Requested reviewers plus requested teams whose review is still pending. */
  readonly pendingReviewRequests: number;
  /** PR author login; null when the account is gone. */
  readonly authorLogin: string | null;
  /** The PR author's account is a `Bot`; false when the account is gone. */
  readonly authorIsBot: boolean;
  /** When the PR closed/merged; null while open. */
  readonly closedAt: Date | null;
  /** GitHub's `updated_at`, the Inbox's default sort key. */
  readonly updatedAt: Date;
  /** GitHub's `created_at`, the Inbox's created sort key. */
  readonly createdAt: Date;
  readonly headRepo?: RepoIdentity;
  readonly baseRepo?: RepoIdentity;
}

/** GitHub's `status` on a listed pull request file. */
export const PullRequestFileStatuses = {
  ADDED: "added",
  REMOVED: "removed",
  MODIFIED: "modified",
  RENAMED: "renamed",
  COPIED: "copied",
  CHANGED: "changed",
  UNCHANGED: "unchanged",
} as const;
export type PullRequestFileStatus = ValueOf<typeof PullRequestFileStatuses>;

/** One changed file's path + churn, as the generation inputs need it. */
export interface PullRequestFile {
  readonly path: string;
  /** A rename's path before it; a copy's source is not this file's old path, so it stays unset. */
  readonly previousPath?: string;
  readonly additions: number;
  readonly deletions: number;
}

export interface RepositoryRef {
  readonly owner: string;
  readonly repo: string;
}

export interface CommitRef {
  readonly owner: string;
  readonly repo: string;
  /** A commit-ish (possibly abbreviated SHA) to resolve. */
  readonly ref: string;
}
