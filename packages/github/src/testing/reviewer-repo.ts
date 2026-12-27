import { HttpStatuses } from "types/http";
import { ReviewCommentSides } from "types/conversation";
import type { Mutable } from "types/utils";
import type { ReviewerRepoClient } from "../client/types";
import { GitHubApiErrorCodes } from "../errors";
import type { RepositoryRef } from "../operations/pull-request/types";
import { PullRequestReviewStates } from "../operations/review";
import type { PendingReviewThread } from "../operations/pending-review-threads";
import type {
  AuthoredReview,
  PendingReviewComment,
} from "../operations/review-pending";
import type {
  AddReviewThreadInput,
  ReviewThread,
} from "../operations/review-thread";
import { SUBMITTED_STATES } from "./consts";
import {
  buildRepoReader,
  listOpenPullRequests,
  readPullRequest,
} from "./repo-reader";
import { buildReviewerMentionReads } from "./reviewer-mentions";
import type { FakeRunner } from "./runners";
import type { FakeReview, FakeReviewThread } from "./types";
import {
  answerAnchorRejected,
  answerNotFound,
  answerOk,
  type FakeAnswer,
} from "./utils";
import type { FakeWorld, PullRequestState } from "./world";

const PENDING_REVIEW_EXISTS = {
  code: GitHubApiErrorCodes.PENDING_REVIEW_EXISTS,
  status: HttpStatuses.UNPROCESSABLE_CONTENT,
  message:
    "failed to create pull request review: GitHub API returned status 422",
} as const;

interface ReviewMatch {
  readonly pull: PullRequestState;
  readonly review: FakeReview;
}

function isPending(review: FakeReview): boolean {
  return review.state === PullRequestReviewStates.PENDING;
}

function findByNodeId(
  world: FakeWorld,
  repo: RepositoryRef,
  reviewNodeId: string,
): ReviewMatch | undefined {
  for (const pull of world.findRepo(repo)?.pullRequests.values() ?? []) {
    const review = pull.reviews.find(
      (candidate) => candidate.reviewNodeId === reviewNodeId,
    );
    if (review !== undefined) {
      return { pull, review };
    }
  }
  return undefined;
}

function findPendingByNodeId(
  world: FakeWorld,
  repo: RepositoryRef,
  reviewNodeId: string,
): ReviewMatch | undefined {
  const match = findByNodeId(world, repo, reviewNodeId);
  return match && isPending(match.review) ? match : undefined;
}

function replaceReview(match: ReviewMatch, next: FakeReview): void {
  match.pull.reviews = match.pull.reviews.map((review) =>
    review === match.review ? next : review,
  );
}

function shapeAuthoredReview(review: FakeReview): AuthoredReview {
  const authored: Mutable<AuthoredReview> = {
    reviewId: review.reviewId,
    state: review.state,
    body: review.body,
  };
  if (review.commitId !== undefined) {
    authored.commitId = review.commitId;
  }
  if (review.submittedAt !== undefined) {
    authored.submittedAt = review.submittedAt;
  }
  return authored;
}

function shapePendingComment({
  input,
}: FakeReviewThread): PendingReviewComment {
  return { path: input.path, body: input.body };
}

function listReviewComments({
  comments = [],
  threads = [],
}: FakeReview): PendingReviewComment[] {
  return [...comments, ...threads.map(shapePendingComment)];
}

/** GitHub names the side of every thread, a file comment's included. */
function shapePendingThread(thread: AddReviewThreadInput): PendingReviewThread {
  const { reviewNodeId: _reviewNodeId, ...held } = thread;
  return { side: ReviewCommentSides.RIGHT, ...held };
}

/** `undefined` when GitHub rejects the anchor. */
function attachThread(
  world: FakeWorld,
  { pull, review }: ReviewMatch,
  thread: AddReviewThreadInput,
): ReviewThread | undefined {
  if (pull.rejectedAnchorPaths.has(thread.path)) {
    return undefined;
  }
  const threadId = `PRRT_${world.claimId("THREAD")}`;
  const threads = [...(review.threads ?? []), { threadId, input: thread }];
  replaceReview({ pull, review }, { ...review, threads });
  return { threadId };
}

/** A review GitHub opens around a single comment or a reply. */
function openCommentReview(world: FakeWorld, pull: PullRequestState): bigint {
  const reviewId = world.claimId("REVIEW");
  pull.reviews.push({
    reviewId,
    reviewNodeId: `PRR_${reviewId}`,
    state: PullRequestReviewStates.COMMENTED,
    body: "",
  });
  return reviewId;
}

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
  world: FakeWorld,
  repo: RepositoryRef,
  run: FakeRunner,
): ReviewerReads {
  return {
    listOpenPullRequests() {
      return run({
        operation: "listOpenPullRequests",
        input: repo,
        answer: () => listOpenPullRequests(world, repo),
      });
    },
    findPendingPullRequestReview(prNumber) {
      const input = { ...repo, prNumber };
      return run({
        operation: "findPendingPullRequestReview",
        input,
        answer: () =>
          readPullRequest(world, input, (pull) => {
            const pending = pull.reviews.find(isPending);
            if (pending === undefined) {
              return undefined;
            }
            const { reviewId, reviewNodeId } = pending;
            return { reviewId, reviewNodeId };
          }),
      });
    },
    listPendingReviewComments(reviewNodeId) {
      return run({
        operation: "listPendingReviewComments",
        input: { reviewNodeId },
        answer: () => {
          const match = findByNodeId(world, repo, reviewNodeId);
          if (match === undefined) {
            return answerNotFound("list pending review comments");
          }
          return answerOk(listReviewComments(match.review));
        },
      });
    },
    listCommentsForReview(input) {
      return run({
        operation: "listCommentsForReview",
        input: { ...input, ...repo },
        answer: () => {
          const pull = world.findPullRequest({ ...input, ...repo });
          const review = pull?.reviews.find(
            ({ reviewId }) => reviewId === input.reviewId,
          );
          if (review === undefined) {
            return answerNotFound("list comments for a review");
          }
          return answerOk(listReviewComments(review));
        },
      });
    },
    readPendingReviewThreads(input) {
      return run({
        operation: "readPendingReviewThreads",
        input,
        answer: () => {
          const match = findPendingByNodeId(world, repo, input.reviewNodeId);
          if (match === undefined) {
            return answerNotFound("read pending review threads");
          }
          const { comments = [], threads = [] } = match.review;
          const asked = new Set(input.threadIds);
          const own = threads.filter(({ threadId }) => asked.has(threadId));
          const rest = threads.filter(({ threadId }) => !asked.has(threadId));
          return answerOk({
            threads: own.map((thread) => shapePendingThread(thread.input)),
            otherComments: [...comments, ...rest.map(shapePendingComment)],
          });
        },
      });
    },
    hasPullRequestReviewPublished(review) {
      const input = { ...review, ...repo };
      return run({
        operation: "hasPullRequestReviewPublished",
        input,
        answer: () =>
          readPullRequest(world, input, (pull) =>
            pull.reviews.some(
              (listed) =>
                listed.reviewId === review.reviewId && !isPending(listed),
            ),
          ),
      });
    },
    listReviewsByAuthor(author) {
      const input = { ...author, ...repo };
      return run({
        operation: "listReviewsByAuthor",
        input,
        answer: () =>
          readPullRequest(world, input, (pull) =>
            pull.reviews
              .filter((review) => review.authorId === author.authorId)
              .map(shapeAuthoredReview),
          ),
      });
    },
    listReviewCommentsSince(window) {
      const input = { ...window, ...repo };
      return run({
        operation: "listReviewCommentsSince",
        input,
        answer: () =>
          readPullRequest(world, input, (pull) => pull.reviewComments),
      });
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
  world: FakeWorld,
  repo: RepositoryRef,
  run: FakeRunner,
  reviewerId: bigint | undefined,
): ReviewerCreates {
  return {
    createPullRequestReview(review) {
      const input = { ...review, ...repo };
      return run({
        operation: "createPullRequestReview",
        input,
        answer: () => {
          const pull = world.findPullRequest(input);
          if (pull === undefined) {
            return answerNotFound("create pull request review");
          }
          if (pull.reviews.some(isPending)) {
            return { ok: false, error: PENDING_REVIEW_EXISTS };
          }
          const reviewId = world.claimId("REVIEW");
          const reviewNodeId = `PRR_${reviewId}`;
          const pending: Mutable<FakeReview> = {
            reviewId,
            reviewNodeId,
            state: PullRequestReviewStates.PENDING,
            commitId: review.commitId,
            body: "",
          };
          if (reviewerId !== undefined) {
            pending.authorId = reviewerId;
          }
          pull.reviews.push(pending);
          return answerOk({ reviewId, reviewNodeId });
        },
      });
    },
    addPullRequestReviewThread(thread) {
      return run({
        operation: "addPullRequestReviewThread",
        input: thread,
        answer: () => {
          const match = findPendingByNodeId(world, repo, thread.reviewNodeId);
          if (match === undefined) {
            return answerNotFound("add pull request review thread");
          }
          const attached = attachThread(world, match, thread);
          if (attached === undefined) {
            return answerAnchorRejected("add pull request review thread");
          }
          return answerOk(attached);
        },
      });
    },
    addPullRequestReviewThreads(threads) {
      return run({
        operation: "addPullRequestReviewThreads",
        input: threads,
        answer: () => {
          const outcomes: (ReviewThread | undefined)[] = [];
          for (const thread of threads) {
            const match = findPendingByNodeId(world, repo, thread.reviewNodeId);
            if (match === undefined) {
              return answerNotFound("add pull request review thread");
            }
            outcomes.push(attachThread(world, match, thread));
          }
          return answerOk(outcomes);
        },
      });
    },
    submitPullRequestReview(submit) {
      return run({
        operation: "submitPullRequestReview",
        input: submit,
        answer: (): FakeAnswer<void> => {
          const match = findPendingByNodeId(world, repo, submit.reviewNodeId);
          if (match === undefined) {
            return answerNotFound("submit pull request review");
          }
          replaceReview(match, {
            ...match.review,
            state: SUBMITTED_STATES[submit.event],
            body: submit.body ?? "",
          });
          return answerOk(undefined);
        },
      });
    },
    createInlineReviewComment(comment) {
      const input = { ...comment, ...repo };
      return run({
        operation: "createInlineReviewComment",
        input,
        answer: () => {
          const pull = world.findPullRequest(input);
          if (pull === undefined) {
            return answerNotFound("create inline review comment");
          }
          if (pull.rejectedAnchorPaths.has(input.path)) {
            return answerAnchorRejected("create inline review comment");
          }
          const commentId = world.claimId("REVIEW_COMMENT");
          return answerOk({
            commentId,
            reviewId: openCommentReview(world, pull),
          });
        },
      });
    },
    createReviewCommentReply(reply) {
      const input = { ...reply, ...repo };
      return run({
        operation: "createReviewCommentReply",
        input,
        answer: () => {
          const pull = world.findPullRequest(input);
          if (pull === undefined) {
            return answerNotFound("create review comment reply");
          }
          const commentId = Number(world.claimId("REVIEW_COMMENT"));
          const reviewId = Number(openCommentReview(world, pull));
          return answerOk({ commentId, reviewId });
        },
      });
    },
  };
}

type ReviewerConvergingWrites = Pick<
  ReviewerRepoClient,
  | "markPullRequestReadyForReview"
  | "setReviewThreadResolution"
  | "deletePendingPullRequestReview"
>;

function buildReviewerConvergingWrites(
  world: FakeWorld,
  repo: RepositoryRef,
  run: FakeRunner,
): ReviewerConvergingWrites {
  return {
    markPullRequestReadyForReview(prNumber) {
      const input = { ...repo, prNumber };
      return run({
        operation: "markPullRequestReadyForReview",
        input,
        answer: () =>
          readPullRequest(world, input, (pull) => {
            const alreadyReady = !pull.info.draft;
            pull.info = { ...pull.info, draft: false };
            return { alreadyReady, githubUpdatedAt: pull.info.updatedAt };
          }),
      });
    },
    setReviewThreadResolution(resolution) {
      const input = { ...resolution, ...repo };
      return run({
        operation: "setReviewThreadResolution",
        input,
        answer: () => {
          const pull = world.findPullRequest(input);
          const thread = pull?.conversation.threads.find(
            (candidate) => candidate.rootCommentId === input.rootCommentId,
          );
          if (pull === undefined || thread === undefined) {
            return answerNotFound("set review thread resolution");
          }
          const threads = pull.conversation.threads.map((candidate) =>
            candidate === thread
              ? { ...thread, isResolved: input.resolved }
              : candidate,
          );
          pull.conversation = { ...pull.conversation, threads };
          return answerOk({
            alreadyInTargetState: thread.isResolved === input.resolved,
          });
        },
      });
    },
    deletePendingPullRequestReview(review) {
      const input = { ...review, ...repo };
      return run({
        operation: "deletePendingPullRequestReview",
        input,
        onNotFound: () => undefined,
        answer: (): FakeAnswer<void> => {
          const pull = world.findPullRequest(input);
          const pending = pull?.reviews.find(
            (listed) =>
              listed.reviewId === review.reviewId && isPending(listed),
          );
          if (pull === undefined || pending === undefined) {
            return answerNotFound("delete pending pull request review");
          }
          pull.reviews = pull.reviews.filter((listed) => listed !== pending);
          return answerOk(undefined);
        },
      });
    },
  };
}

export interface ReviewerRepoRunners {
  readonly reviewerId: bigint | undefined;
  /** Reads with the operator fallback, when the binding has one. */
  readonly read: FakeRunner;
  readonly own: FakeRunner;
}

/** Only the `RepoReader` reads carry a reach, so only they reach the operator. */
export function buildReviewerRepoClient(
  world: FakeWorld,
  repo: RepositoryRef,
  runners: ReviewerRepoRunners,
): ReviewerRepoClient {
  return {
    ...buildRepoReader(world, repo, runners.read),
    ...buildReviewerReads(world, repo, runners.own),
    ...buildReviewerCreates(world, repo, runners.own, runners.reviewerId),
    ...buildReviewerConvergingWrites(world, repo, runners.own),
    ...buildReviewerMentionReads(world, repo, runners.own),
  };
}
