import type { Octokit as CoreOctokit, OctokitOptions } from "@octokit/core";
import { RequestError } from "octokit";
import type { EndpointDefaults, RequestRequestOptions } from "@octokit/types";
import { HttpMethods, HttpStatuses } from "types/http";

/**
 * How long GitHub may send nothing: no headers, or no further bytes of a
 * body. GitHub itself ends a request it has worked on for ten seconds.
 */
export const READ_SILENCE_TIMEOUT_MS = 10_000;

/**
 * The wait before each retry, in attempt order. octokit's own count, so a
 * stray fault reaches the reader no more often; only the waits are shorter.
 */
export const READ_RETRY_DELAYS_MS: readonly number[] = [250, 750, 1_500];

/** No retry starts later than this: a read that met silence is not asked again. */
const READ_RETRY_WINDOW_MS = 8_000;

const GRAPHQL_PATH = "/graphql";
const GRAPHQL_QUERY = /^\s*query\b/;

type ReadOptions = Pick<EndpointDefaults, "method" | "url" | "request"> & {
  readonly query?: unknown;
};

function isRead({ method, url, query }: ReadOptions): boolean {
  if (method === HttpMethods.GET) {
    return true;
  }
  const isGraphqlQuery =
    url === GRAPHQL_PATH &&
    typeof query === "string" &&
    GRAPHQL_QUERY.test(query);
  return isGraphqlQuery;
}

/** An operation that brings its own deadline or retry count keeps it. */
function hasOwnPatience(request: RequestRequestOptions | undefined): boolean {
  return request?.signal !== undefined || request?.["retries"] !== undefined;
}

function isServerFault(error: unknown): boolean {
  return (
    error instanceof RequestError &&
    error.status >= HttpStatuses.INTERNAL_SERVER_ERROR
  );
}

/**
 * Hands the answer on once its body has arrived whole. octokit reads a body
 * that breaks off as an empty one, so the break has to fail the fetch itself.
 */
function createSilenceBoundedFetch(
  fetchAnswer: typeof fetch = globalThis.fetch,
): typeof fetch {
  return async function fetchUntilSilence(input, init) {
    const silence = new AbortController();
    const timer = setTimeout(() => {
      silence.abort(new DOMException("GitHub went silent", "TimeoutError"));
    }, READ_SILENCE_TIMEOUT_MS);
    try {
      const response = await fetchAnswer(input, {
        ...init,
        signal: silence.signal,
      });
      const whole = response.clone();
      const watchBytes = new WritableStream({
        write() {
          timer.refresh();
        },
      });
      await response.body?.pipeTo(watchBytes);
      return whole;
    } finally {
      clearTimeout(timer);
    }
  };
}

async function askWithRetries<Answer>(
  ask: () => Promise<Answer>,
  delaysMs: readonly number[],
  lastStart: number,
): Promise<Answer> {
  try {
    return await ask();
  } catch (error) {
    const [delayMs, ...laterDelaysMs] = delaysMs;
    const isRetryable = isServerFault(error) && delayMs !== undefined;
    if (!isRetryable || Date.now() + delayMs > lastStart) {
      throw error;
    }
    await new Promise((resolve) => {
      setTimeout(resolve, delayMs);
    });
    return askWithRetries(ask, laterDelaysMs, lastStart);
  }
}

/**
 * An octokit plugin for a client whose caller is a person waiting: a read
 * gives up in seconds. A mutation is left alone, with no deadline and no
 * retry of its own, because GitHub may have applied one it never answered.
 */
export function failReadsFast(
  octokit: CoreOctokit,
  clientOptions: OctokitOptions,
): void {
  const delaysMs =
    clientOptions["retry"]?.enabled === false ? [] : READ_RETRY_DELAYS_MS;
  octokit.hook.wrap("request", (request, options) => {
    if (!isRead(options) || hasOwnPatience(options.request)) {
      return request(options);
    }
    // The hook reads the options it was handed, never ones passed on to it.
    options.request = {
      ...options.request,
      fetch: createSilenceBoundedFetch(options.request?.fetch),
      retries: 0,
    };
    return askWithRetries(
      async () => request(options),
      delaysMs,
      Date.now() + READ_RETRY_WINDOW_MS,
    );
  });
}
