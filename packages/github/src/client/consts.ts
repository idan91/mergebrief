import type { UserOctokitOptions } from "../auth/oauth";

/**
 * A create rides a client with retry off: GitHub can apply a POST and still
 * answer 5xx, so a replay is a second object. A rate-limit wait past the cap
 * could carry the create past its claim's lease.
 */
export const CREATE_OCTOKIT_OPTIONS = {
  retry: false,
  maxRetryAfterSeconds: 20,
} as const satisfies UserOctokitOptions;

/**
 * The owner read is a Connection's check, which its job retries, so octokit
 * neither retries nor waits out a rate limit.
 */
export const OWNER_LOOKUP_OCTOKIT_OPTIONS = {
  retry: false,
  maxRetryAfterSeconds: 0,
} as const satisfies UserOctokitOptions;

export const OWNER_LOOKUP_TIMEOUT_MS = 10_000;

/** The origin the URL fallback token's Connection is sealed for and its check reads. */
export const GITHUB_API_ORIGIN = "https://api.github.com";
