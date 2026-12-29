import type { Octokit as CoreOctokit } from "@octokit/core";
import type { OctokitResponse } from "@octokit/types";
import { Octokit } from "octokit";
import { HttpMethods, HttpStatuses } from "types/http";
import { z } from "zod/v4";
import {
  isTurnDue,
  openWrite,
  slowQueries,
  waitForQueryTurn,
  waitUntilDue,
} from "./query-pace";

const GRAPHQL_ROUTE = "/graphql";
const MUTATION_KEYWORD = "mutation";
const TOKEN_MINT_SUFFIX = "/access_tokens";
const READ_METHODS: ReadonlySet<string> = new Set([HttpMethods.GET, "HEAD"]);

/** octokit's id for clients that name none: they share every limiter. */
const SHARED_KEY = "no-id";

/** What the plugin is shown in a query's place: a plain read, which it never queues. */
const QUERY_AS_READ = { method: HttpMethods.GET, url: "/queries" } as const;

/** Stands in for GitHub's answer when a query gave its place back unsent. */
const NOT_SENT = { status: 0, url: "", headers: {}, data: undefined };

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
function checkQueryLimits(key: string, response: GraphqlAnswer): void {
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
    slowQueries(key, retryAfter || DEFAULT_RETRY_AFTER_SECONDS);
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

type SendQuery = () => Promise<OctokitResponse<unknown>>;

/** Each send takes a turn, and the plugin's retry is a send of its own. */
async function sendQueryOnTurn(
  key: string,
  sendQuery: SendQuery,
  runInPlace: (send: SendQuery) => Promise<OctokitResponse<unknown>>,
): Promise<OctokitResponse<unknown>> {
  let turn = await waitForQueryTurn(key);
  const sendIfDue = async () => {
    if (turn.hasLeft) {
      // A retry holds none of the plugin's ten places while it waits.
      turn = await waitForQueryTurn(key);
    } else if (!isTurnDue(turn)) {
      return NOT_SENT;
    }
    turn.hasLeft = true;

    const response = await sendQuery();
    checkQueryLimits(key, response);
    return response;
  };

  let response = await runInPlace(sendIfDue);
  while (response === NOT_SENT) {
    // A limit answer moved the turn while the query waited for a place.
    await waitUntilDue(turn);
    response = await runInPlace(sendIfDue);
  }
  return response;
}

/**
 * Throttles a client built with octokit's own throttle off. The plugin queues
 * every GraphQL call as a write, one a second, and has no option to tell a
 * query apart. So a second client carries the plugin and sends nothing itself:
 * a write runs through it as it is, and a query runs through it as a read, on
 * the turns `query-pace` gives out.
 */
export function throttleQueriesApart(
  octokit: CoreOctokit,
  throttle: ThrottleOptions,
): void {
  const { id: key = SHARED_KEY, onRateLimit, onSecondaryRateLimit } = throttle;
  const throttled = new Octokit({
    log: octokit.log,
    retry: { enabled: false },
    throttle: {
      id: key,
      onRateLimit: slowQueriesOnLimit(key, onRateLimit),
      onSecondaryRateLimit: slowQueriesOnLimit(key, onSecondaryRateLimit),
    },
  });

  octokit.hook.wrap("request", async (request, options) => {
    if (isGraphqlQuery(options)) {
      const asRead = { ...options, ...QUERY_AS_READ };
      return sendQueryOnTurn(
        key,
        async () => request(options),
        async (send) => throttled.hook("request", send, asRead),
      );
    }
    if (!isWrite(options)) {
      return throttled.hook("request", request, options);
    }

    let closeWrite: (() => void) | undefined = openWrite(key);
    const sendWrite = async (sent: typeof options) => {
      closeWrite ??= openWrite(key);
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
