// Threads go out in order, several to a request. Sequential by design:
// GitHub's secondary rate limit punishes concurrent mutations, and the loop
// must stop at the first transport failure or past the write deadline so the
// caller can delete the pending review.
// octokit paces every mutation request, GraphQL included, at one per second
// per viewer, so the number of requests decides how long a submit takes.
import { GitHubApiErrorCodes, type GitHubCallFailure } from "github";
import type { Result } from "types/utils";
import type {
  PostedThreads,
  PostThreadsFailure,
  PostThreadsOptions,
  PublishComment,
  ThreadPoster,
} from "../types";
import { shapeThreadInput } from "./anchor";

const EXPIRED = { ok: false, error: { kind: "publish-expired" } } as const;

/**
 * GitHub's refusals name their reason and stand for the whole request. Any
 * other failure may be the size of the request, or an answer lost on the way.
 */
function shapeRequestFailure(error: GitHubCallFailure): PostThreadsFailure {
  if (error.code === GitHubApiErrorCodes.REQUEST_FAILED) {
    return { kind: "threads-unanswered", error };
  }
  return error;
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
  const rejected: PublishComment[] = [];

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
      unattached = unattached.filter(
        (_comment, index) => outcomes[index] === undefined,
      );
    }

    for (const comment of unattached) {
      if (hasExpired()) {
        return EXPIRED;
      }
      const posted = await poster.postThread(
        shapeThreadInput(reviewNodeId, comment),
      );
      if (posted.ok) {
        continue;
      }
      if (posted.error.code !== GitHubApiErrorCodes.ANCHOR_REJECTED) {
        return { ok: false, error: posted.error };
      }
      rejected.push(comment);
    }
  }

  const landed = comments.filter((comment) => !rejected.includes(comment));
  return { ok: true, value: { landed, rejected } };
}
