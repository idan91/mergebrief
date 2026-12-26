// Threads go out in order, several to a request. Sequential by design:
// GitHub's secondary rate limit punishes concurrent mutations, and the loop
// must stop at the first transport failure or past the write deadline so the
// caller can delete the pending review.
// octokit paces every mutation request, GraphQL included, at one per second
// per viewer, so the number of requests decides how long a submit takes.
import { GitHubApiErrorCodes, type GitHubCallFailure } from "github";
import type { Result } from "types/utils";
import { DEFAULT_RATE_LIMIT_WAIT_SECONDS, MS_PER_SECOND } from "../consts";
import {
  UnsettledCauses,
  type PostedThreads,
  type PostThreadsFailure,
  type PostThreadsOptions,
  type PublishComment,
  type ThreadPoster,
} from "../types";
import { shapeThreadInput } from "./anchor";

const EXPIRED = { ok: false, error: { kind: "publish-expired" } } as const;

function deriveResumeTime(error: GitHubCallFailure): Date {
  const named = "retryAfterSeconds" in error && error.retryAfterSeconds;
  const seconds = named || DEFAULT_RATE_LIMIT_WAIT_SECONDS;
  return new Date(Date.now() + seconds * MS_PER_SECOND);
}

/**
 * A rate limit can stop a request part way, and a failure without a reason
 * may be the size of the request or an answer lost on the way. GitHub's other
 * refusals stand for the whole request.
 */
function shapeRequestFailure(error: GitHubCallFailure): PostThreadsFailure {
  if (error.code === GitHubApiErrorCodes.RATE_LIMITED) {
    return {
      kind: "threads-unsettled",
      cause: UnsettledCauses.RATE_LIMITED,
      error,
      resumeAt: deriveResumeTime(error),
    };
  }
  if (error.code === GitHubApiErrorCodes.REQUEST_FAILED) {
    return {
      kind: "threads-unsettled",
      cause: UnsettledCauses.UNANSWERED,
      error,
    };
  }
  return error;
}

/** Both lists in the comments' own order. */
function partitionThreads(
  comments: readonly PublishComment[],
  threadIds: ReadonlyMap<PublishComment, string>,
): PostedThreads {
  const threads: PostedThreads = { landed: [], rejected: [] };
  for (const comment of comments) {
    const threadId = threadIds.get(comment);
    if (threadId === undefined) {
      threads.rejected.push(comment);
      continue;
    }
    threads.landed.push({ threadId, comment });
  }
  return threads;
}

/**
 * Post every comment as a thread on the pending review. A rejected anchor is
 * collected and the loop goes on, but only once GitHub rejected it in a
 * request of its own; anything else stops the loop and comes back whole for
 * the caller to judge.
 */
export async function postReviewThreads(
  poster: ThreadPoster,
  reviewNodeId: string,
  comments: readonly PublishComment[],
  { hasExpired, threadsPerRequest }: PostThreadsOptions,
): Promise<Result<PostedThreads, PostThreadsFailure>> {
  const threadIds = new Map<PublishComment, string>();

  for (let sent = 0; sent < comments.length; sent += threadsPerRequest) {
    let unattached = comments.slice(sent, sent + threadsPerRequest);

    if (unattached.length > 1) {
      if (hasExpired()) {
        return EXPIRED;
      }
      const inputs = unattached.map((comment) =>
        shapeThreadInput(reviewNodeId, comment),
      );
      const posted = await poster.postThreads(inputs);
      if (!posted.ok) {
        return { ok: false, error: shapeRequestFailure(posted.error) };
      }
      const outcomes = posted.value;
      unattached.forEach((comment, index) => {
        const threadId = outcomes[index]?.threadId;
        if (threadId !== undefined) {
          threadIds.set(comment, threadId);
        }
      });
      unattached = unattached.filter((comment) => !threadIds.has(comment));
    }

    for (const comment of unattached) {
      if (hasExpired()) {
        return EXPIRED;
      }
      const posted = await poster.postThread(
        shapeThreadInput(reviewNodeId, comment),
      );
      if (posted.ok) {
        threadIds.set(comment, posted.value.threadId);
        continue;
      }
      if (posted.error.code !== GitHubApiErrorCodes.ANCHOR_REJECTED) {
        return { ok: false, error: posted.error };
      }
    }
  }

  return { ok: true, value: partitionThreads(comments, threadIds) };
}
