import type { ConversationThread } from "../../../types";

type ReviewThreads = Map<number, ConversationThread[]>;

export function groupReviewThreads(
  threads: readonly ConversationThread[],
): ReviewThreads {
  const linked: ReviewThreads = new Map();
  const seen = new Set<number>();
  for (const thread of threads) {
    if (seen.has(thread.rootCommentId)) {
      continue;
    }
    seen.add(thread.rootCommentId);
    const reviewId = thread.comments[0]?.reviewId;
    if (reviewId === undefined) {
      continue;
    }
    const group = linked.get(reviewId) ?? [];
    group.push(thread);
    linked.set(reviewId, group);
  }
  return linked;
}
