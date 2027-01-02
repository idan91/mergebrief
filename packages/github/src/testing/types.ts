import type { InstallationId, RepoId } from "persistence";
import type { Result, ValueOf } from "types/utils";
import type { UserInstallation } from "../auth/oauth";
import type {
  GitHubReader,
  InstallationGitHub,
  InstallationRepoClient,
  OperatorBindingOptions,
  OperatorToken,
  RepoScoped,
  ReviewerBindingOptions,
  ReviewerCredential,
  ReviewerGitHub,
  ReviewerRepoClient,
} from "../client/types";
import type { GitHubApiError } from "../errors";
import type { CollaboratorPermission } from "../operations/collaborator-permission/types";
import type { RepoCollaborators } from "../operations/collaborators";
import type { AppInstallationAccount } from "../operations/app-installations";
import type { InstallationPresence } from "../operations/installation/types";
import type {
  MentionableTeam,
  MentionableUser,
} from "../operations/mentions/types";
import type { PrConversation } from "../operations/conversation";
import type { PersonProfile } from "../operations/person";
import type { IssueInfo, IssueRef } from "../operations/issue";
import type {
  CompareDiffRef,
  PullRequestFile,
  PullRequestInfo,
  PullRequestRef,
  RepositoryRef,
} from "../operations/pull-request/types";
import type {
  InstallationRepository,
  RepositoryInfo,
} from "../operations/repo";
import type { RepoFileResult } from "../operations/repo-file";
import type { ReviewCommentListing } from "../operations/review-comment-list";
import type {
  AddReviewThreadInput,
  ReviewThread,
} from "../operations/review-thread";
import type { PullRequestReviewState } from "../operations/review";
import type { PendingReviewComment } from "../operations/review-pending";
import type {
  CheckRun,
  CommitStatus,
  RequiredStatusCheck,
} from "../operations/status-checks/types";
import type { GitHubAccountType, RepositoryVisibility } from "../types";
import type { AuthorAssociation } from "../webhook/types";

/** Every method a binding exposes, named as the interfaces name it. */
export type GitHubOperation =
  | Exclude<
      | keyof ReviewerRepoClient
      | keyof InstallationRepoClient
      | keyof ReviewerGitHub
      | keyof InstallationGitHub,
      "forRepo"
    >
  | "readInstallationPresence"
  | "listAppInstallationAccounts";

export const CredentialKinds = {
  REVIEWER: "reviewer",
  INSTALLATION: "installation",
  OPERATOR: "operator",
  /** The App's own JWT, for reads about an installation itself. */
  APP: "app",
} as const;
export type CredentialKind = ValueOf<typeof CredentialKinds>;

/** Who a call reached GitHub as. */
export type FakeCredential =
  | {
      readonly kind:
        | typeof CredentialKinds.REVIEWER
        | typeof CredentialKinds.OPERATOR;
      readonly token: string;
    }
  | {
      readonly kind: typeof CredentialKinds.INSTALLATION;
      readonly installationId: InstallationId;
    }
  | { readonly kind: typeof CredentialKinds.APP };

/** The PR a seeded comment sits on, and its author's GitHub user id. */
export interface FakeCommentThread {
  readonly prNumber: number;
  readonly authorId: bigint;
}

/** One request that reached the fake, in the order it arrived. */
export interface FakeGitHubCall {
  readonly operation: GitHubOperation;
  readonly credential: FakeCredential;
  readonly input: unknown;
}

/** How GitHub refuses an arranged call. */
export const FakeFailures = {
  NOT_FOUND: "not-found",
  FORBIDDEN: "forbidden",
  UNAUTHORIZED: "unauthorized",
  RATE_LIMITED: "rate-limited",
  SERVER_ERROR: "server-error",
  /** A 422 on a comment whose anchor the pinned commit's diff no longer holds. */
  ANCHOR_REJECTED: "anchor-rejected",
  /** A 422 on a review pinned to a commit the pull request no longer holds. */
  UNKNOWN_COMMIT: "unknown-commit",
  /** A 422 on a push a repository rule refuses. */
  RULE_REFUSED: "rule-refused",
  /** A 406: GitHub will not render a diff past its size limits. */
  NOT_ACCEPTABLE: "not-acceptable",
  /** A 422 on a diff GitHub did not render in time. */
  DIFF_RENDER_TIMEOUT: "diff-render-timeout",
  /** A checked compare diff whose file count is not the expected one, or short of its bytes. */
  DIFF_INCOMPLETE: "diff-incomplete",
  /** A checked compare diff GitHub did not render before the attempts or deadline ran out. */
  DIFF_TIMED_OUT: "diff-timed-out",
  /** A file read whose path holds a directory, symlink or submodule. */
  NOT_A_BLOB: "not-a-blob",
  /** A file read whose blob does not decode as UTF-8 text. */
  NOT_TEXT: "not-text",
} as const;
export type FakeFailure = ValueOf<typeof FakeFailures>;

/** How the live read keeps a pull request from one credential. */
export const FakeFactsHidings = {
  /** GitHub shows no such pull request: its alias answers null. */
  NOT_SHOWN: "not-shown",
  /** GitHub refused the alias, as for SAML: the page holds no entry. */
  WITHHELD: "withheld",
} as const;
export type FakeFactsHiding = ValueOf<typeof FakeFactsHidings>;

export interface FakeReviewThread extends ReviewThread {
  readonly input: AddReviewThreadInput;
}

export interface FakeReview {
  readonly reviewId: bigint;
  readonly reviewNodeId: string;
  readonly state: PullRequestReviewState;
  readonly body: string;
  readonly authorId?: bigint;
  readonly authorLogin?: string;
  readonly authorType?: GitHubAccountType;
  readonly authorAssociation?: AuthorAssociation;
  readonly submittedAt?: Date;
  /** The head the review was submitted against. */
  readonly commitId?: string;
  /** Those the viewer wrote on GitHub. */
  readonly comments?: readonly PendingReviewComment[];
  /** Those a client attached, in order. */
  readonly threads?: readonly FakeReviewThread[];
}

/** A pull request as a test arranges it; absent parts read as empty. */
export interface FakePullRequest {
  readonly info: PullRequestInfo;
  readonly files?: readonly PullRequestFile[];
  readonly diff?: string;
  readonly conversation?: PrConversation;
  readonly imageSources?: readonly string[];
  readonly videoSources?: readonly string[];
  readonly reviews?: readonly FakeReview[];
  readonly reviewComments?: ReviewCommentListing;
  /** Paths GitHub refuses a comment anchor on, as for a file outside the diff. */
  readonly rejectedAnchorPaths?: readonly string[];
}

export interface FakeCompare {
  readonly diff?: string;
  /** Absent answers the span's base itself, as for a head branched off the base tip. */
  readonly mergeBase?: string;
}

/** A path at a ref; an absent ref is the default branch. */
export interface FakeFileRef {
  readonly path: string;
  readonly ref?: string;
}

/** What a test arranges before a call reaches the fake. */
export interface FakeGitHubArrange {
  addRepository(info: RepositoryInfo): void;
  addPullRequest(ref: PullRequestRef, pull: FakePullRequest): void;
  /** A review lands on an arranged pull request, listed after the earlier ones. */
  addReview(ref: PullRequestRef, review: FakeReview): void;
  /** A check run on the commit `ref`, listed after the earlier ones. */
  addCheckRun(repo: RepositoryRef, ref: string, run: CheckRun): void;
  /** A status on the commit `ref`; the newest lists first, as on GitHub. */
  addCommitStatus(repo: RepositoryRef, ref: string, status: CommitStatus): void;
  /** The checks the branch's rulesets require, with any App pin. */
  setRequiredStatusChecks(
    repo: RepositoryRef,
    branch: string,
    checks: readonly RequiredStatusCheck[],
  ): void;
  /** Change an arranged pull request's facts, as a push or a draft toggle does. */
  updatePullRequest(ref: PullRequestRef, info: Partial<PullRequestInfo>): void;
  addCompare(
    repo: RepositoryRef,
    span: RepoScoped<CompareDiffRef>,
    compare: FakeCompare,
  ): void;
  addRepoFile(
    repo: RepositoryRef,
    file: FakeFileRef,
    result: RepoFileResult,
  ): void;
  addIssue(ref: IssueRef, issue: IssueInfo): void;
  /** A repository with none arranged reads public. */
  setRepositoryVisibility(
    repo: RepositoryRef,
    visibility: RepositoryVisibility,
  ): void;
  addInstallation(
    installation: UserInstallation,
    repositories: ReadonlyMap<RepoId, InstallationRepository>,
  ): void;
  /** A person a login lookup finds, whatever the casing asked for. */
  addPerson(person: PersonProfile): void;
  addCollaborators(repo: RepositoryRef, listing: RepoCollaborators): void;
  /** A login with none arranged reads `none`, as on a private repository. */
  addCollaboratorPermission(
    repo: RepositoryRef,
    login: string,
    permission: CollaboratorPermission,
  ): void;
  /** Who GitHub says can be mentioned in the repo, in its answer order. */
  addMentionableUsers(
    repo: RepositoryRef,
    users: readonly MentionableUser[],
  ): void;
  /** The teams an org shows the viewer. */
  addTeams(org: string, teams: readonly MentionableTeam[]): void;
  /** A comment with a `thread` is on that PR's listing, by that author. */
  addComment(
    repo: RepositoryRef,
    commentId: bigint,
    body: string,
    thread?: FakeCommentThread,
  ): void;
  /** The comment is gone, as when someone deletes it on GitHub. */
  removeComment(repo: RepositoryRef, commentId: bigint): void;
  addBranch(repo: RepositoryRef, branch: string): void;
  /** The live read on `credential` hides `ref`; every other read still sees it. */
  hideFacts(
    ref: PullRequestRef,
    credential: CredentialKind,
    hiding: FakeFactsHiding,
  ): void;
  /** Every later read of the file fails; a not-found folds to absent. */
  failRepoFile(
    repo: RepositoryRef,
    file: FakeFileRef,
    failure: FakeFailure,
  ): void;
  /** Every later `operation` on `credential` (every credential when absent) fails. */
  failOn(
    operation: GitHubOperation,
    failure: FakeFailure,
    credential?: CredentialKind,
  ): void;
  /** GitHub answers 401 to every call carrying `token`. */
  rejectToken(token: string): void;
  /** Every repository the installation holds; wins over `addInstallation`'s map. */
  setInstallationRepoIds(
    installationId: InstallationId,
    repoIds: readonly RepoId[],
  ): void;
  /** Uninstalled: presence reads gone and every binding call answers the mint's 404. */
  removeInstallation(installationId: InstallationId): void;
}

/**
 * An in-memory GitHub behind the production binding signatures. The binders
 * keep the bindings' rules: one write surface per credential, the operator
 * fallback inside `operatorReads` only, a create never replayed.
 */
export interface FakeGitHub extends FakeGitHubArrange {
  bindReviewerGitHub(
    credential: ReviewerCredential,
    options: ReviewerBindingOptions,
  ): ReviewerGitHub;
  bindInstallationGitHub(installationId: InstallationId): InstallationGitHub;
  bindOperatorGitHub(
    token: OperatorToken,
    options?: OperatorBindingOptions,
  ): GitHubReader;
  /** Unarranged installations read present. */
  readInstallationPresence(
    installationId: InstallationId,
  ): Promise<Result<InstallationPresence, GitHubApiError>>;
  /** The account of every arranged installation that names an `accountId`. */
  listAppInstallationAccounts(): Promise<
    Result<AppInstallationAccount[], GitHubApiError>
  >;
  readonly calls: readonly FakeGitHubCall[];
  listCalls(operation: GitHubOperation): FakeGitHubCall[];
  /** The repository's live comments by id, in posting order. */
  readComments(repo: RepositoryRef): ReadonlyMap<bigint, string>;
  /** The pull request's live reviews, a pending one included. */
  readReviews(ref: PullRequestRef): readonly FakeReview[];
}
