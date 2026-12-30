import { HttpStatuses } from "types/http";
// Retry tuning for every Octokit this package constructs. GitHub's 406 on a
// diff/compare fetch means "diff too large to render", permanent for that
// span, so retrying is pure waste, but it is absent from the retry plugin's
// default `doNotRetry` list. Supplying `doNotRetry` REPLACES that default
// list, so the defaults are repeated here alongside 406.
export const DO_NOT_RETRY_STATUSES = [
  HttpStatuses.BAD_REQUEST,
  HttpStatuses.UNAUTHORIZED,
  HttpStatuses.FORBIDDEN,
  HttpStatuses.NOT_FOUND,
  HttpStatuses.NOT_ACCEPTABLE,
  HttpStatuses.GONE,
  HttpStatuses.UNPROCESSABLE_CONTENT,
  HttpStatuses.UNAVAILABLE_FOR_LEGAL_REASONS,
] as const;

export interface RetryOptions {
  doNotRetry: number[];
}

/**
 * The `retry` options block passed at client construction. A client that caps
 * its rate-limit wait leaves a 429 to the throttling plugin, which holds the
 * cap; the retry plugin would ask again before the cap is read.
 */
export function retryOptions(maxRetryAfterSeconds?: number): RetryOptions {
  const doNotRetry: number[] = [...DO_NOT_RETRY_STATUSES];
  if (maxRetryAfterSeconds !== undefined) {
    doNotRetry.push(HttpStatuses.TOO_MANY_REQUESTS);
  }
  return { doNotRetry };
}
