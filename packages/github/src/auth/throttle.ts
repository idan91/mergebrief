import type { Octokit as CoreOctokit } from "@octokit/core";
import { Octokit } from "octokit";
import { HttpMethods, HttpStatuses } from "types/http";
import { z } from "zod/v4";
import {
  openWrite,
  recordAnswerTime,
  slowQueries,
  waitForQueryTurn,
} from "./query-pace";

const GRAPHQL_ROUTE = "/graphql";
const MUTATION_KEYWORD = "mutation";
const TOKEN_MINT_SUFFIX = "/access_tokens";
const READ_METHODS: ReadonlySet<string> = new Set([HttpMethods.GET, "HEAD"]);

/** octokit's id for clients that name none: they share every limiter. */
const SHARED_KEY = "no-id";

/** What the plugin is shown in a query's place: a plain read, which it never queues. */
const QUERY_AS_READ = { method: HttpMethods.GET, url: "/queries" } as const;

/** GitHub's advice for a secondary limit that names no wait. */
const DEFAULT_RETRY_AFTER_SECONDS = 60;
const SECONDARY_LIMIT_MESSAGE = /\bsecondary rate\b/i;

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
  /** Keys the queries' turns, where GitHub counts them apart; `id` unless given. */
  readonly queryId?: string | undefined;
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

/** A token mint is a POST that changes nothing a query reads. */
function isWrite({ method, url }: { method: string; url: string }): boolean {
  return !READ_METHODS.has(method) && !url.endsWith(TOKEN_MINT_SUFFIX);
}

const graphqlErrorsSchema = z.object({
  errors: z.array(
    z.object({ type: z.string().optional(), message: z.string().optional() }),
  ),
});

interface GraphqlAnswer {
  readonly data: unknown;
  readonly headers: Readonly<Record<string, string | number | undefined>>;
}

/** GitHub may answer a query's limit with a 200, which the plugin takes for a success. */
function checkQueryLimits(sharedKey: string, response: GraphqlAnswer): void {
  const parsed = graphqlErrorsSchema.safeParse(response.data);
  if (!parsed.success) {
    return;
  }
  const { errors } = parsed.data;
  if (errors.some(({ type }) => type === "RATE_LIMITED")) {
    // The plugin's own error for this, with the status it looks for on a read.
    throw Object.assign(new Error("GraphQL Rate Limit Exceeded"), {
      status: HttpStatuses.FORBIDDEN,
      response,
      data: response.data,
    });
  }
  const isSecondaryLimit = errors.some(({ message = "" }) =>
    SECONDARY_LIMIT_MESSAGE.test(message),
  );
  if (isSecondaryLimit) {
    const retryAfter = Number(response.headers["retry-after"]);
    slowQueries(sharedKey, retryAfter || DEFAULT_RETRY_AFTER_SECONDS);
  }
}

/** Any limit answer slows the key's queries, whichever call drew it. */
function slowQueriesOnLimit(key: string, decide: LimitHandler): LimitHandler {
  return (retryAfter, options, octokit) => {
    slowQueries(key, retryAfter);
    const limited =
      options.url === QUERY_AS_READ.url
        ? { ...options, method: HttpMethods.POST, url: GRAPHQL_ROUTE }
        : options;
    return decide(retryAfter, limited, octokit);
  };
}

/**
 * Throttles a client built with octokit's own throttle off. The plugin queues
 * every GraphQL call as a write, one a second, and has no option to tell a
 * query apart. So a second client carries the plugin and sends nothing itself:
 * a write runs through it as it is, and a query runs through it as a read, on
 * the turns `query-pace` gives out.
 *
 * GitHub names whose budget a primary limit spends, so it slows that `queryId`
 * alone. It does not say how wide a secondary limit reaches, so one slows every
 * client of the `id`.
 */
export function throttleQueriesApart(
  octokit: CoreOctokit,
  throttle: ThrottleOptions,
): void {
  const { id = SHARED_KEY, onRateLimit, onSecondaryRateLimit } = throttle;
  const { queryId = id } = throttle;
  const throttled = new Octokit({
    log: octokit.log,
    retry: { enabled: false },
    throttle: {
      id,
      onRateLimit: slowQueriesOnLimit(queryId, onRateLimit),
      onSecondaryRateLimit: slowQueriesOnLimit(id, onSecondaryRateLimit),
    },
  });

  octokit.hook.wrap("request", async (request, options) => {
    if (isGraphqlQuery(options)) {
      await waitForQueryTurn(queryId, id);
      const sendQuery = async () => {
        const sentAt = performance.now();
        try {
          const response = await request(options);
          checkQueryLimits(id, response);
          return response;
        } finally {
          recordAnswerTime(id, performance.now() - sentAt);
        }
      };
      const asRead = { ...options, ...QUERY_AS_READ };
      return throttled.hook("request", sendQuery, asRead);
    }
    if (!isWrite(options)) {
      return throttled.hook("request", request, options);
    }

    let closeWrite: (() => void) | undefined = openWrite(queryId);
    const sendWrite = async (sent: typeof options) => {
      closeWrite ??= openWrite(queryId);
      try {
        return await request(sent);
      } finally {
        closeWrite();
        closeWrite = undefined;
      }
    };
    try {
      return await throttled.hook("request", sendWrite, options);
    } finally {
      closeWrite?.();
    }
  });
}
