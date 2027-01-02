import { createReviewCommentReply } from "../operations/conversation";
import { createInlineReviewComment } from "../operations/inline-comment";
import { markPullRequestReadyForReview } from "../operations/mark-ready";
import { listOpenPullRequests } from "../operations/pull-request";
import { refreshOpenPullRequests } from "../operations/pull-request/open-pulls";
import type { RepositoryRef } from "../operations/pull-request/types";
import { setReviewThreadResolution } from "../operations/resolve-thread";
import { createPullRequestReview } from "../operations/review";
import { listReviewCommentsSince } from "../operations/review-comment-list";
import {
  listCommentsForReview,
  listPendingReviewComments,
  deletePendingPullRequestReview,
  listReviewsByAuthor,
} from "../operations/review-pending";
import { readPendingReviewThreads } from "../operations/pending-review-threads";
import { submitPullRequestReview } from "../operations/review-submit";
import {
  addPullRequestReviewThread,
  addPullRequestReviewThreads,
} from "../operations/review-thread";
import { buildRepoReader } from "./repo-reader";
import { buildReviewerMentionReads } from "./reviewer-mentions";
import type { ReviewerRepoClient, ReviewerRunners } from "./types";

type ReviewerReads = Pick<
  ReviewerRepoClient,
  | "listOpenPullRequests"
  | "listPendingReviewComments"
  | "listCommentsForReview"
  | "readPendingReviewThreads"
  | "listReviewsByAuthor"
  | "listReviewCommentsSince"
>;

function buildReviewerReads(
  repo: RepositoryRef,
  { own, create }: ReviewerRunners,
): ReviewerReads {
  return {
    listOpenPullRequests(held) {
      return own((octokit) =>
        held === undefined
          ? listOpenPullRequests(octokit, repo)
          : refreshOpenPullRequests(octokit, repo, held),
      );
    },
    listPendingReviewComments(reviewNodeId, patience) {
      return own(
        (octokit) =>
          listPendingReviewComments(octokit, reviewNodeId, {
            waitsOutLimit: patience !== undefined,
          }),
        patience,
      );
    },
    listCommentsForReview(review) {
      return own((octokit) =>
        listCommentsForReview(octokit, { ...review, ...repo }),
      );
    },
    // Read inside a submit's claim, which an uncapped rate-limit wait outlasts.
    readPendingReviewThreads(input) {
      return create((octokit) => readPendingReviewThreads(octokit, input));
    },
    listReviewsByAuthor(input, patience) {
      return own(
        (octokit) => listReviewsByAuthor(octokit, { ...input, ...repo }),
        patience,
      );
    },
    listReviewCommentsSince(input) {
      return own((octokit) =>
        listReviewCommentsSince(octokit, { ...input, ...repo }),
      );
    },
  };
}

type ReviewerCreates = Pick<
  ReviewerRepoClient,
  | "createPullRequestReview"
  | "addPullRequestReviewThread"
  | "addPullRequestReviewThreads"
  | "submitPullRequestReview"
  | "createInlineReviewComment"
  | "createReviewCommentReply"
>;

function buildReviewerCreates(
  repo: RepositoryRef,
  { create }: ReviewerRunners,
): ReviewerCreates {
  return {
    createPullRequestReview(input) {
      return create((octokit) =>
        createPullRequestReview(octokit, { ...input, ...repo }),
      );
    },
    addPullRequestReviewThread(input) {
      return create((octokit) => addPullRequestReviewThread(octokit, input));
    },
    addPullRequestReviewThreads(inputs) {
      return create((octokit) => addPullRequestReviewThreads(octokit, inputs));
    },
    submitPullRequestReview(input) {
      return create((octokit) => submitPullRequestReview(octokit, input));
    },
    createInlineReviewComment(input) {
      return create((octokit) =>
        createInlineReviewComment(octokit, { ...input, ...repo }),
      );
    },
    createReviewCommentReply(input) {
      return create((octokit) =>
        createReviewCommentReply(octokit, { ...input, ...repo }),
      );
    },
  };
}

type ReviewerConvergingWrites = Pick<
  ReviewerRepoClient,
  | "markPullRequestReadyForReview"
  | "setReviewThreadResolution"
  | "deletePendingPullRequestReview"
>;

/** A replay of these converges on the same state, so they keep retry on. */
function buildReviewerConvergingWrites(
  repo: RepositoryRef,
  { own }: ReviewerRunners,
): ReviewerConvergingWrites {
  return {
    markPullRequestReadyForReview(prNumber) {
      return own((octokit) =>
        markPullRequestReadyForReview(octokit, { ...repo, prNumber }),
      );
    },
    setReviewThreadResolution(input) {
      return own((octokit) =>
        setReviewThreadResolution(octokit, { ...input, ...repo }),
      );
    },
    deletePendingPullRequestReview(review, patience) {
      return own(
        (octokit) =>
          deletePendingPullRequestReview(octokit, { ...review, ...repo }),
        patience,
      );
    },
  };
}

/**
 * Only the `RepoReader` reads may fall back to the operator token, each
 * within its reach; everything else runs on the reviewer's token only.
 */
export function buildReviewerRepoClient(
  repo: RepositoryRef,
  runners: ReviewerRunners,
): ReviewerRepoClient {
  return {
    ...buildRepoReader(repo, runners.read),
    ...buildReviewerReads(repo, runners),
    ...buildReviewerCreates(repo, runners),
    ...buildReviewerConvergingWrites(repo, runners),
    ...buildReviewerMentionReads(repo, runners),
  };
}
