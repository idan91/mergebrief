import type { RateLimitPatience, ReviewerRepoClient } from "github";
import { REQUEST_MAX_RETRY_AFTER_SECONDS } from "../../../../../access/consts";
import {
  MS_PER_SECOND,
  SETTLE_MARGIN_MS,
  SETTLE_MAX_RETRY_AFTER_SECONDS,
} from "../consts";

function deriveSettlePatience(writeDeadline: Date): RateLimitPatience {
  const lastRetryAt = writeDeadline.getTime() - SETTLE_MARGIN_MS;
  const leftSeconds = Math.floor((lastRetryAt - Date.now()) / MS_PER_SECOND);
  const wantedSeconds = Math.min(leftSeconds, SETTLE_MAX_RETRY_AFTER_SECONDS);
  return {
    maxRetryAfterSeconds: Math.max(
      wantedSeconds,
      REQUEST_MAX_RETRY_AFTER_SECONDS,
    ),
  };
}

/**
 * The repo client of one submit. The calls that settle a failed one sit a
 * rate limit out while the submit has time left: given up on, a half-sent
 * review stays on GitHub and holds back the reviewer's next submit.
 */
export function buildSettlingRepoClient(
  repo: ReviewerRepoClient,
  writeDeadline: Date,
): ReviewerRepoClient {
  return {
    ...repo,
    listReviewsByAuthor(input) {
      return repo.listReviewsByAuthor(
        input,
        deriveSettlePatience(writeDeadline),
      );
    },
    listPendingReviewComments(reviewNodeId) {
      return repo.listPendingReviewComments(
        reviewNodeId,
        deriveSettlePatience(writeDeadline),
      );
    },
    deletePendingPullRequestReview(review) {
      return repo.deletePendingPullRequestReview(
        review,
        deriveSettlePatience(writeDeadline),
      );
    },
  };
}
