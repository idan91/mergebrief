import { GitHubApiErrorCodes, type GitHubCallFailure } from "github";
import { setTimeout as sleep } from "node:timers/promises";
import { DEFAULT_RATE_LIMIT_WAIT_SECONDS, MS_PER_SECOND } from "../consts";

/** When GitHub said to come back after this rate limit. */
export function deriveResumeTime(error: GitHubCallFailure): Date {
  const named = "retryAfterSeconds" in error && error.retryAfterSeconds;
  const seconds = named || DEFAULT_RATE_LIMIT_WAIT_SECONDS;
  return new Date(Date.now() + seconds * MS_PER_SECOND);
}

/**
 * Wait out a rate limit that ends before the write deadline, because it may
 * refuse the look and the delete as well. A longer one is not waited for.
 */
export async function waitOutRateLimit(
  error: GitHubCallFailure,
  writeDeadline: Date,
): Promise<void> {
  if (error.code !== GitHubApiErrorCodes.RATE_LIMITED) {
    return;
  }
  const resumeAt = deriveResumeTime(error);
  if (resumeAt < writeDeadline) {
    await sleep(resumeAt.getTime() - Date.now());
  }
}
