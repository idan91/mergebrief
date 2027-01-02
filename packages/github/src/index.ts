// ENTRY POINT: the package's ONLY export (`package.json` `exports["."]`).
// Everything importable from `"github"` is re-exported here, grouped by folder.

// --- root: cross-cutting plumbing ------------------------------------------

// Zod-parsed env config; env is injected, never read from `process.env`.
export { loadConfig, FALLBACK_TOKEN_KEY } from "./config";
export type { GitHubConfig } from "./config";

// GitHub's account `type` and repository visibility vocabularies, read by
// webhook parsing and REST reads.
export { GitHubAccountTypes, RepositoryVisibilities } from "./types";
export type { RepositoryVisibility } from "./types";

// Shared sanitized API-error shape: the single sanitization chokepoint.
export { GitHubApiErrorCodes, buildRenewalUnavailableError } from "./errors";
export type { GitHubApiError, GitHubApiErrorCode } from "./errors";

// How a caller ranks a failed call: too large, not rendered, permanent.
export {
  isDiffTooLarge,
  isNotAcceptable,
  isPermanentGitHubError,
  isSpanUnrendered,
} from "./call-failures";

// --- auth/: how a client gets CONSTRUCTED + AUTHENTICATED ------------------

// GitHub App authentication. JWT signing and installation-token
// minting/caching are owned by octokit's `App` class, not hand-rolled here.
export { createAppClient } from "./auth/app";
export type { AppClient } from "./auth/app";

// Reviewer OAuth (user-to-server) helpers: web-flow URL, code exchange, token
// refresh, and the user-token REST reads the callback needs. Sanitized
// `Result`s throughout.
export {
  createOAuthApp,
  buildAuthorizationUrl,
  exchangeWebFlowCode,
  refreshUserToken,
  deleteUserToken,
  fetchAuthenticatedUser,
  listUserInstallations,
  createUserOctokit,
  OAuthErrorCodes,
} from "./auth/oauth";
export type {
  GitHubOAuthApp,
  OAuthError,
  OAuthErrorCode,
  UserInstallation,
  UserOctokitFactory,
  UserOctokitOptions,
} from "./auth/oauth";
export type { QuickReads } from "./auth/quick-reads";

// --- client/: GitHub bound to one credential ---------------------------------

// Retry, token renewal and the operator read fallback live inside a binding.
// One binding per request or job.
export { bindReviewerGitHub } from "./client/reviewer";
export { bindInstallationGitHub } from "./client/installation";
export { bindOperatorGitHub, isOperatorToken } from "./client/operator";
export { GITHUB_API_ORIGIN } from "./client/consts";
export {
  isTokenRefusal,
  readOperatorTokenOwner,
} from "./client/operator-owner";
export {
  CredentialFailureCodes,
  OperatorTokenReads,
  RenewalFailureCodes,
} from "./client/types";
export type {
  CredentialFailure,
  RenewalFailure,
  GitHubCall,
  GitHubCallFailure,
  GitHubReader,
  InstallationGitHub,
  InstallationRepoClient,
  OperatorBindingOptions,
  OperatorReads,
  OperatorToken,
  OperatorTokenRead,
  OperatorTokenSource,
  RateLimitPatience,
  RepoReader,
  RepoScoped,
  ReviewerBindingOptions,
  ReviewerCredential,
  ReviewerGitHub,
  ReviewerRepoClient,
} from "./client/types";

// --- webhook/: what GitHub PUSHES at us -------------------------------------

// Webhook HMAC verification: constant-time, over the RAW body.
export { verifyWebhookSignature } from "./webhook/verify";

// Webhook event parsing: Zod-validated, branded, discriminated.
export {
  parseWebhookEvent,
  ParsedWebhookEventKinds,
  PullRequestActions,
  InstallationActions,
  InstallationRepositoriesActions,
} from "./webhook/events";
export type {
  ParsedWebhookEvent,
  ParsedPullRequestEvent,
  ParsedPullRequestReviewEvent,
  ParsedInstallationEvent,
  ParsedInstallationRepositoriesEvent,
  ParsedGitHubAppAuthorizationEvent,
  ParsedCheckRunEvent,
  ParsedStatusEvent,
  ReportedCheckRun,
  ReportedCommitStatus,
  ParsedWebhookEventKind,
  PullRequestAction,
} from "./webhook/events";
export {
  CheckRunActions,
  TRUSTED_AUTHOR_ASSOCIATIONS,
  type AuthorAssociation,
} from "./webhook/types";

// --- operations/: what we CALL on GitHub (REST + GraphQL) -------------------

// The operations a binding runs are its methods; here are their shapes, and
// the calls made outside a binding.

export type { IssueComment } from "./operations/comments";
export type { InstallationRepository, RepositoryInfo } from "./operations/repo";
// Installation presence, on the App's own JWT: 404 reads gone.
export {
  listFailedHookDeliveries,
  listHookDeliveries,
  redeliverHookDelivery,
} from "./operations/hook-deliveries";
export type {
  HookDelivery,
  HookDeliveryPage,
  UnreadableDelivery,
} from "./operations/hook-deliveries";
export {
  readInstallationPresence,
  verifyRepositoryInstallation,
} from "./operations/installation";
// The accounts the App is installed on, on the App's own JWT.
export { listAppInstallationAccounts } from "./operations/app-installations";
export type { AppInstallationAccount } from "./operations/app-installations";
export type { PersonProfile } from "./operations/person";
export { InstallationPresences } from "./operations/installation/types";
export type { InstallationPresence } from "./operations/installation/types";
export { RepoFileKinds } from "./operations/repo-file";
export type { RepoFileResult } from "./operations/repo-file";
export type {
  CommitFileRef,
  RepoFileTexts,
} from "./operations/repo-file-texts";
export { fetchPullRequest } from "./operations/pull-request";
export type {
  PullRequestRef,
  PullRequestInfo,
  PullRequestFile,
  RepositoryRef,
} from "./operations/pull-request";
export {
  createHeldOpenPulls,
  type HeldOpenPulls,
} from "./operations/pull-request/open-pulls";
export { getLiveReadKey, LIVE_READ_PAGE_SIZE } from "./operations/live-read";
export type { LiveReadPage, PullRequestFacts } from "./operations/live-read";
export type { IssueInfo } from "./operations/issue";

export { PullRequestReviewStates } from "./operations/review";
export type {
  PendingReview,
  PullRequestReviewState,
} from "./operations/review";
export { ReviewSubjectTypes } from "./operations/review-thread";
export type {
  AddReviewThreadInput,
  LineReviewThreadInput,
  ReviewThread,
  ReviewThreadOutcomes,
} from "./operations/review-thread";
export type {
  PendingReviewThread,
  PendingReviewThreads,
} from "./operations/pending-review-threads";
export type {
  AuthoredReview,
  PendingReviewComment,
} from "./operations/review-pending";
export type {
  ListedReviewComment,
  ReviewCommentListing,
} from "./operations/review-comment-list";
export { ReviewEvents } from "./operations/review-submit";
export type {
  SubmitPullRequestReviewInput,
  ReviewEvent,
} from "./operations/review-submit";

export type {
  CreateInlineReviewCommentInput,
  CreateLineInlineReviewCommentInput,
  InlineReviewCommentResult,
} from "./operations/inline-comment";

export type { SetReviewThreadResolutionResult } from "./operations/resolve-thread";

export { TRUSTED_COLLABORATOR_PERMISSIONS } from "./operations/collaborator-permission/types";

// What reports on a commit, and which checks a branch requires.
export {
  CheckRunConclusions,
  CommitStatusStates,
} from "./operations/status-checks/types";
export type {
  CheckRun,
  CommitStatus,
  CommitStatusState,
  RequiredStatusCheck,
} from "./operations/status-checks/types";
export type { SubmittedReview } from "./operations/review-list";
export type { RepoCollaborators } from "./operations/collaborators";

// What GitHub offers a reviewer who types `@`, on the reviewer's own token.
export { MentionTargetKinds } from "./operations/mentions/types";
export type {
  MentionTarget,
  MentionableTeam,
  MentionableUser,
} from "./operations/mentions/types";

export type { RenderedMediaSources } from "./operations/attachments";

export type {
  ReviewCommentReplyResult,
  PrConversation,
} from "./operations/conversation";
