// The single sanitization chokepoint for GitHub API failures: every thrown
// error funnels through `mapRequestError`/`mapGraphqlError` so no auth header,
// token, request URL, or raw response body reaches a `Result` error, only an
// HTTP status and a static, caller-supplied context string.
import { RequestError } from "octokit";
import type { ValueOf } from "types/utils";
import { HttpStatuses } from "types/http";
import { z } from "zod/v4";

export const GitHubApiErrorCodes = {
  NOT_FOUND: "not-found",
  FORBIDDEN: "forbidden",
  UNAUTHORIZED: "unauthorized",
  RATE_LIMITED: "rate-limited",
  /** A 200 whose payload is a directory, symlink or submodule, not a blob. */
  NOT_A_BLOB: "not-a-blob",
  /** A blob whose base64 payload does not decode as UTF-8 text. */
  NOT_TEXT: "not-text",
  /** A push or delete a repository rule refused; the App's permission is not the cause. */
  RULE_REFUSED: "rule-refused",
  /** A comment anchor (path or line) the pinned commit's diff does not hold. */
  ANCHOR_REJECTED: "anchor-rejected",
  /** A review pinned to a commit GitHub does not know: the PR was rewritten. */
  UNKNOWN_COMMIT: "unknown-commit",
  /** The viewer already holds a PENDING review on this PR. */
  PENDING_REVIEW_EXISTS: "pending-review-exists",
  /** A 200 diff whose file count is not the expected one, or short of its declared bytes. */
  DIFF_INCOMPLETE: "diff-incomplete",
  /** GitHub did not render the diff in time: its repeated 422, or the caller's deadline. */
  DIFF_TIMED_OUT: "diff-timed-out",
  REQUEST_FAILED: "request-failed",
} as const;
export type GitHubApiErrorCode = ValueOf<typeof GitHubApiErrorCodes>;

export interface GitHubApiError {
  readonly code: GitHubApiErrorCode;
  readonly renewalUnavailable?: true;
  /** HTTP status, when the failure was an HTTP response (absent for network/transport errors). */
  readonly status?: number;
  /**
   * Sanitized summary. Derived only from the HTTP status and a static context
   * label, never the upstream message, response body, or request headers
   * (which may carry the installation token).
   */
  readonly message: string;
  /**
   * How long GitHub asked a rate-limited caller to wait. Only the calls a
   * review submit makes under its claim say so; every other one waits by itself.
   */
  readonly retryAfterSeconds?: number;
}

const MS_PER_SECOND = 1000;

/** The phrase octokit's throttling plugin keys its secondary-limit retry on. */
const SECONDARY_RATE_LIMIT_PATTERN = /\bsecondary rate\b/i;

/**
 * GitHub signals throttling with a 429 or a 403. A 403 names it by
 * `x-ratelimit-remaining: 0` for the primary limit, `retry-after` for a
 * secondary one, or only in the message for a secondary one with neither
 * header. The message is read here and never copied into the result.
 */
function isRateLimited403(error: RequestError): boolean {
  if (SECONDARY_RATE_LIMIT_PATTERN.test(error.message)) {
    return true;
  }
  const headers = error.response?.headers;
  if (headers === undefined) {
    return false;
  }
  if (headers["x-ratelimit-remaining"] === "0") {
    return true;
  }
  return headers["retry-after"] !== undefined;
}

/** GitHub is metering the caller, so asking again soon only makes it worse. */
export function isRateLimited(error: RequestError): boolean {
  return (
    error.status === HttpStatuses.TOO_MANY_REQUESTS || isRateLimited403(error)
  );
}

const GRAPHQL_RATE_LIMITED = "RATE_LIMITED";

// GraphQL reports a spent limit with status 200. octokit's throttling plugin
// throws a plain Error for it, with the whole response attached.
const throttledGraphqlErrorSchema = z.object({
  response: z.object({
    headers: z.record(z.string(), z.unknown()),
    data: z.object({
      errors: z.array(z.object({ type: z.string().optional() })),
    }),
  }),
});

type ResponseHeaders = Readonly<Record<string, unknown>>;

/** The headers of a rate limit the throttling plugin threw, else `undefined`. */
function readThrottledGraphqlHeaders(
  error: unknown,
): ResponseHeaders | undefined {
  const parsed = throttledGraphqlErrorSchema.safeParse(error);
  if (!parsed.success) {
    return undefined;
  }
  const { headers, data } = parsed.data.response;
  const isLimited = data.errors.some(
    ({ type }) => type === GRAPHQL_RATE_LIMITED,
  );
  return isLimited ? headers : undefined;
}

function readSecondsToReset(headers: ResponseHeaders): number | undefined {
  const resetAt = Number(headers["x-ratelimit-reset"]);
  if (!(resetAt > 0)) {
    return undefined;
  }
  const secondsLeft = Math.ceil(resetAt - Date.now() / MS_PER_SECOND);
  return Math.max(secondsLeft, 0) + 1;
}

/**
 * The wait a rate-limited response names, in whole seconds: `retry-after`, or
 * the time to `x-ratelimit-reset` once the primary limit is spent.
 */
function readRetryAfterSeconds(error: unknown): number | undefined {
  const throttledHeaders = readThrottledGraphqlHeaders(error);
  const isRequestError = error instanceof RequestError;
  const refusedHeaders = isRequestError ? error.response?.headers : undefined;
  const headers: ResponseHeaders = throttledHeaders ?? refusedHeaders ?? {};
  const retryAfter = Number(headers["retry-after"]);
  if (retryAfter > 0) {
    return retryAfter;
  }
  const isSpent =
    throttledHeaders !== undefined || headers["x-ratelimit-remaining"] === "0";
  return isSpent ? readSecondsToReset(headers) : undefined;
}

function codeForStatus(status: number): GitHubApiErrorCode {
  switch (status) {
    case HttpStatuses.UNAUTHORIZED: {
      return GitHubApiErrorCodes.UNAUTHORIZED;
    }
    case HttpStatuses.FORBIDDEN: {
      return GitHubApiErrorCodes.FORBIDDEN;
    }
    case HttpStatuses.NOT_FOUND: {
      return GitHubApiErrorCodes.NOT_FOUND;
    }
    case HttpStatuses.TOO_MANY_REQUESTS: {
      return GitHubApiErrorCodes.RATE_LIMITED;
    }
    default: {
      return GitHubApiErrorCodes.REQUEST_FAILED;
    }
  }
}

export function isNotFoundResponse(error: unknown): boolean {
  return (
    error instanceof RequestError && error.status === HttpStatuses.NOT_FOUND
  );
}

/**
 * Map any thrown value from an octokit request into a sanitized
 * `GitHubApiError`. `context` must be a STATIC verb phrase supplied by the
 * caller, never interpolated from user/GitHub input.
 */
export function mapRequestError(
  error: unknown,
  context: string,
): GitHubApiError {
  if (error instanceof RequestError) {
    const code =
      error.status === HttpStatuses.FORBIDDEN && isRateLimited403(error)
        ? GitHubApiErrorCodes.RATE_LIMITED
        : codeForStatus(error.status);
    return {
      code,
      status: error.status,
      message: `failed to ${context}: GitHub API returned status ${error.status}`,
    };
  }
  return {
    code: GitHubApiErrorCodes.REQUEST_FAILED,
    message: `failed to ${context}: GitHub API request did not complete`,
  };
}

/**
 * A 200 the caller asked to read as a file that is something else: a
 * directory listing, a symlink, a submodule pointer. PERMANENT for this path
 * and ref, so a caller answers rather than inviting a retry.
 */
export function notABlobError(context: string): GitHubApiError {
  return {
    code: GitHubApiErrorCodes.NOT_A_BLOB,
    message: `failed to ${context}: path is not a file blob`,
  };
}

/**
 * A blob that arrived but is not UTF-8 text: malformed base64, or bytes no
 * decoder accepts. PERMANENT for this path and ref, like `not-a-blob`, so a
 * caller answers rather than retrying against the same bytes.
 */
export function notTextError(context: string): GitHubApiError {
  return {
    code: GitHubApiErrorCodes.NOT_TEXT,
    message: `failed to ${context}: file is not utf-8 text`,
  };
}

export function buildDiffIncompleteError(context: string): GitHubApiError {
  return {
    code: GitHubApiErrorCodes.DIFF_INCOMPLETE,
    message: `failed to ${context}: GitHub returned an incomplete diff`,
  };
}

/** `status` is GitHub's last refusal; absent when the caller's deadline ended it. */
export function buildDiffTimedOutError(
  context: string,
  status?: number,
): GitHubApiError {
  const message = `failed to ${context}: GitHub did not render the diff in time`;
  if (status === undefined) {
    return { code: GitHubApiErrorCodes.DIFF_TIMED_OUT, message };
  }
  return { code: GitHubApiErrorCodes.DIFF_TIMED_OUT, status, message };
}

/** GitHub 401ed the token and then did not answer its rotation. */
export function buildRenewalUnavailableError(): GitHubApiError {
  return {
    code: GitHubApiErrorCodes.REQUEST_FAILED,
    renewalUnavailable: true,
    message: "failed to renew the reviewer token: GitHub did not answer",
  };
}

/** GraphQL answers a pull request the token cannot see with a null field, not an HTTP status. */
export function pullRequestNotFoundError(context: string): GitHubApiError {
  return {
    code: GitHubApiErrorCodes.NOT_FOUND,
    message: `failed to ${context}: pull request not found`,
  };
}

export function unexpectedResponseError(context: string): GitHubApiError {
  return {
    code: GitHubApiErrorCodes.REQUEST_FAILED,
    message: `failed to ${context}: unexpected GitHub API response shape`,
  };
}

/** A 2xx whose body stopped part way, or ended before it was whole. */
export function buildCutOffError(context: string): GitHubApiError {
  return {
    code: GitHubApiErrorCodes.REQUEST_FAILED,
    message: `failed to ${context}: GitHub's answer was cut off`,
  };
}

// GraphQL failures arrive as `GraphqlResponseError`: HTTP 200 with an
// `errors` array carrying a `type` discriminator. The octokit umbrella does
// not export the class, so detection is structural (name + errors array)
// rather than `instanceof`.
interface GraphqlErrorEntry {
  readonly type?: string;
}

function isGraphqlResponseError(error: unknown): error is {
  readonly name: string;
  readonly errors: readonly GraphqlErrorEntry[];
} {
  // Fully structural: `instanceof Error` would reject a wrapped or
  // cross-realm error carrying the same shape.
  if (typeof error !== "object" || error === null) {
    return false;
  }
  return (
    "name" in error &&
    error.name === "GraphqlResponseError" &&
    "errors" in error &&
    Array.isArray(error.errors)
  );
}

/**
 * Whether a thrown GraphQL response carries entries of `type` and nothing
 * else; a mixed array keeps its rate-limit or auth classification.
 */
export function hasOnlyGraphqlErrorType(error: unknown, type: string): boolean {
  if (!isGraphqlResponseError(error) || error.errors.length === 0) {
    return false;
  }
  return error.errors.every(
    (entry) =>
      typeof entry === "object" && entry !== null && entry.type === type,
  );
}

// Rate-limit beats forbidden beats not-found: a throttled query can carry
// stale-looking secondary errors, and retry guidance differs per class.
const GRAPHQL_TYPE_PRECEDENCE: ReadonlyArray<{
  readonly type: string;
  readonly code: GitHubApiErrorCode;
}> = [
  { type: GRAPHQL_RATE_LIMITED, code: GitHubApiErrorCodes.RATE_LIMITED },
  { type: "FORBIDDEN", code: GitHubApiErrorCodes.FORBIDDEN },
  { type: "NOT_FOUND", code: GitHubApiErrorCodes.NOT_FOUND },
];

/**
 * Sanitizing sibling of `mapRequestError` for `octokit.graphql` calls: same
 * contract: `context` is a STATIC verb phrase, and no upstream message,
 * token, or response text reaches the result.
 */
export function mapGraphqlError(
  error: unknown,
  context: string,
): GitHubApiError {
  if (error instanceof RequestError) {
    return mapRequestError(error, context);
  }
  if (isGraphqlResponseError(error)) {
    const types = new Set(
      error.errors.map((entry) =>
        typeof entry === "object" && entry !== null ? entry.type : undefined,
      ),
    );
    const matched = GRAPHQL_TYPE_PRECEDENCE.find(({ type }) => types.has(type));
    return {
      code: matched?.code ?? GitHubApiErrorCodes.REQUEST_FAILED,
      message: `failed to ${context}: GitHub GraphQL query failed`,
    };
  }
  if (readThrottledGraphqlHeaders(error) !== undefined) {
    return {
      code: GitHubApiErrorCodes.RATE_LIMITED,
      message: `failed to ${context}: GitHub GraphQL query failed`,
    };
  }
  return {
    code: GitHubApiErrorCodes.REQUEST_FAILED,
    message: `failed to ${context}: GitHub GraphQL request did not complete`,
  };
}

/** `mapGraphqlError` with the wait GitHub named, for a caller that decides on it. */
export function mapGraphqlErrorWithWait(
  error: unknown,
  context: string,
): GitHubApiError {
  const failure = mapGraphqlError(error, context);
  const retryAfterSeconds = readRetryAfterSeconds(error);
  const wasRateLimited = failure.code === GitHubApiErrorCodes.RATE_LIMITED;
  if (!wasRateLimited || retryAfterSeconds === undefined) {
    return failure;
  }
  return { ...failure, retryAfterSeconds };
}
