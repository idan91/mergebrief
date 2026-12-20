import type { ConversationResponse } from "contract";
import {
  createCombinedHistory,
  isOwnerContext,
  type AppDatabase,
} from "persistence";
import type { PullRequestAccess } from "../../../../../access/types";

export async function captureDiscussion(
  handle: AppDatabase,
  access: PullRequestAccess,
  conversation: ConversationResponse,
): Promise<void> {
  const { row, rowScope } = access;
  const { baseSha, githubHeadSha: headSha } = row;
  if (isOwnerContext(rowScope) || !baseSha || !headSha) {
    return;
  }

  const reviews = conversation.reviews.map((review) => ({
    reference: `review:${review.reviewId}`,
    text: review.body,
    author: review.author.login,
    url: review.url,
    limited: conversation.hasMoreReviews,
  }));
  const timeline = conversation.prComments.map((comment) => ({
    reference: `timeline:${comment.commentId}`,
    text: comment.body,
    author: comment.author.login,
    url: comment.url,
    limited: conversation.hasMorePrComments,
  }));
  const replies = conversation.threads.flatMap((thread) =>
    thread.comments.map((comment) => ({
      reference: `comment:${comment.commentId}`,
      text: comment.body,
      author: comment.author.login,
      url: comment.url,
      limited: conversation.hasMoreThreads || thread.hasMoreComments,
    })),
  );

  const history = createCombinedHistory(handle, rowScope);
  try {
    await history.observeDiscussion(
      { pullRequestId: row.id, baseSha, headSha },
      [...reviews, ...timeline, ...replies],
    );
  } catch {
    // An optional history write must never hide a successful GitHub read.
    return;
  }
}
