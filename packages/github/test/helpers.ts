import { RequestError, type Octokit } from "octokit";
import type { vi } from "vitest";
import { LEAKED_TOKEN } from "./fixtures/graphql-error";

export function mockGraphqlOctokit(graphql: ReturnType<typeof vi.fn>): Octokit {
  const stub = { graphql };
  return stub as unknown as Octokit;
}

/** Plants the token in the request and in the response body, so a leak from either one shows. */
export function makeRequestError(
  status: number,
  message = `status ${status}`,
  responseHeaders: Record<string, string> = {},
): RequestError {
  const url = "https://api.github.com";
  return new RequestError(message, status, {
    request: {
      method: "POST",
      url,
      headers: { authorization: `token ${LEAKED_TOKEN}` },
    },
    response: {
      status,
      url,
      headers: responseHeaders,
      data: { message, token: LEAKED_TOKEN },
    },
  });
}

/** The `input` variable of the first mutation sent. */
export function readSentInput(graphql: ReturnType<typeof vi.fn>): object {
  const [, variables] = graphql.mock.calls[0] ?? [];
  const input: unknown =
    typeof variables === "object" && variables !== null && "input" in variables
      ? variables.input
      : undefined;
  if (typeof input !== "object" || input === null) {
    throw new Error("expected a mutation input");
  }
  return input;
}
