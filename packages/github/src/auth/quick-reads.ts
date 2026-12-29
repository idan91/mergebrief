import { RequestError, type Octokit } from "octokit";
import type { EndpointDefaults, RequestRequestOptions } from "@octokit/types";
import { HttpMethods, HttpStatuses } from "types/http";
import { isRateLimited } from "../errors";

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

/** Reads that give up early, and whom to tell when asking again is no use. */
export interface QuickReads {
  /** GitHub is rate limiting: the caller must not ask again by itself. */
  readonly onRateLimit: () => void;
}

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
 * Makes a client's reads give up in seconds, for a caller that asks again
 * itself. A mutation is left alone, with no deadline and no retry of its own,
 * because GitHub may have applied one it never answered. A 429 falls back to
 * octokit's own patience, unless the client caps its rate-limit wait.
 */
export function failReadsFast(
  octokit: Octokit,
  { onRateLimit }: QuickReads,
  maxRetryAfterSeconds?: number,
): void {
  octokit.hook.wrap("request", async (request, options) => {
    const patient = options.request;
    if (!isRead(options) || hasOwnPatience(patient)) {
      return request(options);
    }

    // The hook reads the options it was handed, never ones passed on to it.
    options.request = {
      ...patient,
      fetch: createSilenceBoundedFetch(patient?.fetch),
      retries: 0,
    };
    try {
      return await askWithRetries(
        async () => request(options),
        READ_RETRY_DELAYS_MS,
        Date.now() + READ_RETRY_WINDOW_MS,
      );
    } catch (error) {
      if (!(error instanceof RequestError) || !isRateLimited(error)) {
        throw error;
      }
      onRateLimit();
      const waitsOutLimit =
        error.status === HttpStatuses.TOO_MANY_REQUESTS &&
        maxRetryAfterSeconds === undefined;
      if (!waitsOutLimit) {
        throw error;
      }
      options.request = patient;
      return request(options);
    }
  });
}
