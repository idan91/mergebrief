import {
  CredentialFailureCodes,
  GitHubApiErrorCodes,
  PullRequestReviewStates,
  ReviewEvents,
  type GitHubCallFailure,
  type PullRequestReviewState,
  type ReviewEvent,
} from "github";
import {
  DiffSides,
  ReviewCommentSides,
  ReviewOutcomes,
  type DiffSide,
  type ReviewCommentSide,
  type ReviewOutcome,
} from "types";
import { HttpStatuses } from "types/http";

/** The stored side vocabulary as GitHub names it. */
export const SideOnGithub: Readonly<Record<DiffSide, ReviewCommentSide>> = {
  [DiffSides.OLD]: ReviewCommentSides.LEFT,
  [DiffSides.NEW]: ReviewCommentSides.RIGHT,
};

export const MS_PER_SECOND = 1000;

/**
 * How far before a claim's stamp the in-doubt lookup reaches. GitHub stamps
 * whole seconds on its own clock; author, body and anchor keep a wide
 * window from matching anything else.
 */
export const IN_DOUBT_LOOKUP_MARGIN_MS = 5 * 60 * MS_PER_SECOND;

/** How long before a claim's lease runs out its last GitHub write may leave. */
export const WRITE_DEADLINE_MARGIN_MS = 30 * MS_PER_SECOND;

/**
 * The longest rate limit a call that settles a failed submit sits out:
 * octokit's own wait for a secondary limit that names none.
 */
export const SETTLE_MAX_RETRY_AFTER_SECONDS = 60;

/**
 * How long before the write deadline such a wait ends, so the calls after it
 * still answer inside the web tier's budget for a submit (150 s).
 */
export const SETTLE_MARGIN_MS = 15 * MS_PER_SECOND;

/** The FE's outcome vocabulary → GitHub's review event (1:1, never inferred). */
export const OutcomeToEvent: Readonly<Record<ReviewOutcome, ReviewEvent>> = {
  [ReviewOutcomes.COMMENT]: ReviewEvents.COMMENT,
  [ReviewOutcomes.APPROVE]: ReviewEvents.APPROVE,
  [ReviewOutcomes.REQUEST_CHANGES]: ReviewEvents.REQUEST_CHANGES,
};

/** The outcome a submitted review shows; a dismissed one no longer says. */
export const StateToOutcome: Readonly<
  Partial<Record<PullRequestReviewState, ReviewOutcome>>
> = {
  [PullRequestReviewStates.COMMENTED]: ReviewOutcomes.COMMENT,
  [PullRequestReviewStates.APPROVED]: ReviewOutcomes.APPROVE,
  [PullRequestReviewStates.CHANGES_REQUESTED]: ReviewOutcomes.REQUEST_CHANGES,
};

/** The answers that prove GitHub did not run a mutation. */
export const REFUSED_CODES: ReadonlySet<GitHubCallFailure["code"]> = new Set([
  CredentialFailureCodes.CREDENTIAL_UNREADABLE,
  GitHubApiErrorCodes.UNAUTHORIZED,
  GitHubApiErrorCodes.FORBIDDEN,
  GitHubApiErrorCodes.NOT_FOUND,
  GitHubApiErrorCodes.RATE_LIMITED,
]);
export const REFUSED_STATUSES: ReadonlySet<number | undefined> = new Set([
  HttpStatuses.BAD_REQUEST,
  HttpStatuses.UNPROCESSABLE_CONTENT,
]);
