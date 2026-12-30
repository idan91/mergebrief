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
  findPendingPullRequestReview,
  hasPullRequestReviewPublished,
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
  | "findPendingPullRequestReview"
  | "listPendingReviewComments"
  | "listCommentsForReview"
  | "readPendingReviewThreads"
  | "hasPullRequestReviewPublished"
  | "listReviewsByAuthor"
  | "listReviewCommentsSince"
>;

function buildReviewerReads(
  repo: RepositoryRef,
  { own, create }: ReviewerRunners,
): ReviewerReads {
  return {
    listOpenPullRequests(held) {
      return own(
        (octokit) =>
          held === undefined
            ? listOpenPullRequests(octokit, repo)
            : refreshOpenPullRequests(octokit, repo, held),
        "list open pull requests",
      );
    },
    findPendingPullRequestReview(prNumber) {
      return own(
        (octokit) =>
          findPendingPullRequestReview(octokit, { ...repo, prNumber }),
        "find pending pull request review",
      );
    },
    listPendingReviewComments(reviewNodeId, patience) {
      return own(
        (octokit) =>
          listPendingReviewComments(octokit, reviewNodeId, {
            waitsOutLimit: patience !== undefined,
          }),
        "list pending review comments",
        patience,
      );
    },
    listCommentsForReview(review) {
      return own(
        (octokit) => listCommentsForReview(octokit, { ...review, ...repo }),
        "list comments for a review",
      );
    },
    // Read inside a submit's claim, which an uncapped rate-limit wait outlasts.
    readPendingReviewThreads(input) {
      return create(
        (octokit) => readPendingReviewThreads(octokit, input),
        "read pending review threads",
      );
    },
    hasPullRequestReviewPublished(review) {
      return own(
        (octokit) =>
          hasPullRequestReviewPublished(octokit, { ...review, ...repo }),
        "check pull request review state",
      );
    },
    listReviewsByAuthor(input, patience) {
      return own(
        (octokit) => listReviewsByAuthor(octokit, { ...input, ...repo }),
        "list reviews by author",
        patience,
      );
    },
    listReviewCommentsSince(input) {
      return own(
        (octokit) => listReviewCommentsSince(octokit, { ...input, ...repo }),
        "list review comments",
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
      return create(
        (octokit) => createPullRequestReview(octokit, { ...input, ...repo }),
        "create pull request review",
      );
    },
    addPullRequestReviewThread(input) {
      return create(
        (octokit) => addPullRequestReviewThread(octokit, input),
        "add pull request review thread",
      );
    },
    addPullRequestReviewThreads(inputs) {
      return create(
        (octokit) => addPullRequestReviewThreads(octokit, inputs),
        "add pull request review threads",
      );
    },
    submitPullRequestReview(input) {
      return create(
        (octokit) => submitPullRequestReview(octokit, input),
        "submit pull request review",
      );
    },
    createInlineReviewComment(input) {
      return create(
        (octokit) => createInlineReviewComment(octokit, { ...input, ...repo }),
        "create inline review comment",
      );
    },
    createReviewCommentReply(input) {
      return create(
        (octokit) => createReviewCommentReply(octokit, { ...input, ...repo }),
        "create review comment reply",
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
      return own(
        (octokit) =>
          markPullRequestReadyForReview(octokit, { ...repo, prNumber }),
        "mark pull request ready for review",
      );
    },
    setReviewThreadResolution(input) {
      return own(
        (octokit) => setReviewThreadResolution(octokit, { ...input, ...repo }),
        "set review thread resolution",
      );
    },
    deletePendingPullRequestReview(review, patience) {
      return own(
        (octokit) =>
          deletePendingPullRequestReview(octokit, { ...review, ...repo }),
        "delete pending pull request review",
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
