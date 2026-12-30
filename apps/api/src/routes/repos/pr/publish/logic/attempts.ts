// How a submit sends its threads, and what it tries once a pending review
// had to be deleted because nobody can say what it holds.
import {
  MIN_THREADS_TO_SHARE,
  RESEND_MARGIN_MS,
  THREADS_PER_REQUEST,
  THREADS_PER_SMALLER_REQUEST,
} from "../consts";
import {
  UnsettledCauses,
  type PendingReviewAttempt,
  type ThreadsUnsettledFailure,
} from "../types";

export function planFirstAttempt(commentCount: number): PendingReviewAttempt {
  const shares = commentCount >= MIN_THREADS_TO_SHARE;
  return {
    threadsPerRequest: shares ? THREADS_PER_REQUEST : 1,
    isRestart: false,
    hasWaited: false,
  };
}

/**
 * The next attempt, `undefined` when the failure is final. One thread to a
 * request is the last resort: there GitHub answers for each thread itself.
 * A rate limit is waited out once, and only with time left to send it all.
 */
export function planNextAttempt(
  last: PendingReviewAttempt,
  failure: ThreadsUnsettledFailure,
  writeDeadline: Date,
): PendingReviewAttempt | undefined {
  if (last.threadsPerRequest === 1) {
    return undefined;
  }

  switch (failure.cause) {
    case UnsettledCauses.RATE_LIMITED: {
      const resumeAt = failure.resumeAt?.getTime() ?? Date.now();
      const hasTime = resumeAt + RESEND_MARGIN_MS < writeDeadline.getTime();
      if (last.hasWaited || !hasTime) {
        return undefined;
      }
      return { ...last, isRestart: true, hasWaited: true };
    }
    case UnsettledCauses.UNANSWERED: {
      const isFirstSize = last.threadsPerRequest === THREADS_PER_REQUEST;
      const threadsPerRequest = isFirstSize ? THREADS_PER_SMALLER_REQUEST : 1;
      return { ...last, threadsPerRequest, isRestart: true };
    }
    case UnsettledCauses.UNVERIFIED: {
      return { ...last, threadsPerRequest: 1, isRestart: true };
    }
  }
}
