import type { Octokit as CoreOctokit } from "@octokit/core";
import { Octokit } from "octokit";

/** The pace GitHub asks of mutations, kept as the queries' long-run pace. */
export const QUERY_SPACING_MS = 1_000;

/**
 * Query turns a key may save up, a quiet minute's worth. GitHub allows 2,000
 * GraphQL points and 60 seconds of GraphQL CPU a minute, and 5,000 points an
 * hour: at one point a query, a minute holds at most 120 of them and an hour
 * 3,660.
 */
export const SAVED_QUERY_TURNS = 60;

const GRAPHQL_ROUTE = "/graphql";
const MUTATION_KEYWORD = "mutation";

interface LimitedRequest {
  readonly method: string;
  readonly url: string;
  readonly request: { readonly retryCount: number };
}

type LimitHandler = (
  retryAfter: number,
  options: LimitedRequest,
  octokit: CoreOctokit,
) => boolean;

export interface ThrottleOptions {
  /** Keys every limiter; clients without one share octokit's own default. */
  readonly id?: string;
  readonly onRateLimit: LimitHandler;
  readonly onSecondaryRateLimit: LimitHandler;
}

/**
 * True only for a document that cannot hold a mutation: a mutation spells the
 * keyword out, so a document without the word has none, whatever comments,
 * fragments or further operations it carries. Every doubt reads as a write.
 */
export function isGraphqlQuery(options: Record<string, unknown>): boolean {
  const { url, query } = options;
  if (url !== GRAPHQL_ROUTE || typeof query !== "string") {
    return false;
  }
  return !query.includes(MUTATION_KEYWORD);
}

/** When each key's next saved turn falls due, on the monotonic clock. */
const nextTurnAt = new Map<string, number>();

function reserveQueryTurn(key: string): number {
  const now = performance.now();
  const oldestSavedTurn = now - (SAVED_QUERY_TURNS - 1) * QUERY_SPACING_MS;
  for (const [idleKey, turnAt] of nextTurnAt) {
    if (turnAt <= oldestSavedTurn) {
      nextTurnAt.delete(idleKey);
    }
  }

  const turnAt = nextTurnAt.get(key) ?? oldestSavedTurn;
  nextTurnAt.set(key, turnAt + QUERY_SPACING_MS);
  return Math.max(turnAt - now, 0);
}

/** Stands in for the plugin's `write` limiter group on the queries' side. */
const queryTurns = {
  key(key: string) {
    return {
      async schedule(_job: unknown, run: () => Promise<void>): Promise<void> {
        const waitMs = reserveQueryTurn(key);
        if (waitMs > 0) {
          await new Promise((resolve) => setTimeout(resolve, waitMs));
        }
        return run();
      },
    };
  },
};

/**
 * Throttles a client built with octokit's own throttle off. The plugin queues
 * every GraphQL call as a write, one a second, and has no option to tell a
 * query apart. So two clients carry the plugin and send nothing themselves:
 * one keeps its limiters whole, the other swaps the write queue for
 * `queryTurns`, and each request runs through one of them. Both share the
 * plugin's limiters by key, its cap of ten calls at once included.
 */
export function throttleQueriesApart(
  octokit: CoreOctokit,
  throttle: ThrottleOptions,
): void {
  const shared = { log: octokit.log, retry: { enabled: false } };
  const writes = new Octokit({ ...shared, throttle });
  const queries = new Octokit({
    ...shared,
    throttle: { ...throttle, write: queryTurns },
  });

  octokit.hook.wrap("request", (request, options) => {
    const { hook } = isGraphqlQuery(options) ? queries : writes;
    return hook("request", request, options);
  });
}
