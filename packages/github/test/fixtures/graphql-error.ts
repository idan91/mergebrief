// Structural `GraphqlResponseError` fixture: the class is not exported from the
// octokit umbrella, so tests shape it the way `@octokit/graphql` builds it: an
// Error named "GraphqlResponseError" carrying the `errors` array and the raw
// response.
import { RequestError } from "octokit";

// A leaked auth header/token must never surface in a sanitized error: tests
// plant this in thrown errors and assert it never escapes.
export const LEAKED_TOKEN = "ghs_PLANTED_INSTALLATION_TOKEN";
export const UPSTREAM_TEXT =
  "Could not resolve to a Repository with the name 'o/r'.";

export function graphqlResponseError(
  errors: ReadonlyArray<{ type?: string; message: string }>,
): Error {
  const error = new Error(
    `Request failed due to following response errors:\n${UPSTREAM_TEXT}`,
  );
  error.name = "GraphqlResponseError";
  return Object.assign(error, {
    errors,
    request: {
      method: "POST",
      url: "https://api.github.com/graphql",
      headers: { authorization: `token ${LEAKED_TOKEN}` },
    },
    response: { data: null, errors, token: LEAKED_TOKEN },
    data: null,
  });
}

/** A secondary limit, which answers a GraphQL request with status 403. */
export function makeSecondaryLimitError(
  retryAfterSeconds: number,
): RequestError {
  const url = "https://api.github.com/graphql";
  const status = 403;
  return new RequestError("secondary rate limit", status, {
    request: { method: "POST", url, headers: {} },
    response: {
      status,
      url,
      headers: { "retry-after": String(retryAfterSeconds) },
      data: {},
    },
  });
}
