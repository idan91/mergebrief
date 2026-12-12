import type { ReviewerId } from "persistence";
import type { Result } from "types/utils";
import { createUserOctokit, requestAuthenticatedUser } from "../auth/oauth";
import {
  GitHubApiErrorCodes,
  type GitHubApiError,
  type GitHubApiErrorCode,
} from "../errors";
import {
  OWNER_LOOKUP_OCTOKIT_OPTIONS,
  OWNER_LOOKUP_TIMEOUT_MS,
} from "./consts";
import type { OperatorOwnerOptions, OperatorToken } from "./types";

/** The answers that refuse a token for good: a 401, a 403 that is no rate limit, a 404. */
const REFUSAL_CODES: ReadonlySet<GitHubApiErrorCode> = new Set([
  GitHubApiErrorCodes.UNAUTHORIZED,
  GitHubApiErrorCodes.FORBIDDEN,
  GitHubApiErrorCodes.NOT_FOUND,
]);

/** Whether a failed owner read refuses the token, rather than leaving it unjudged. */
export function isTokenRefusal(error: GitHubApiError): boolean {
  return REFUSAL_CODES.has(error.code);
}

/**
 * Asks GitHub once, under `OWNER_LOOKUP_TIMEOUT_MS`, whose token this is
 * (`GET /user`, the cheapest authenticated read). The error is the package's
 * sanitized one, which holds nothing GitHub wrote.
 */
export async function readOperatorTokenOwner(
  token: OperatorToken,
  options: OperatorOwnerOptions = {},
): Promise<Result<ReviewerId, GitHubApiError>> {
  const createOctokit = options.octokitFactory ?? createUserOctokit;
  const octokit = createOctokit(token, OWNER_LOOKUP_OCTOKIT_OPTIONS);
  const signal = AbortSignal.timeout(OWNER_LOOKUP_TIMEOUT_MS);
  const user = await requestAuthenticatedUser(octokit, signal);
  if (!user.ok) {
    return user;
  }
  return { ok: true, value: user.value.reviewerId };
}
