// The order and count of calls reaching GitHub under octokit's real throttle
// plugin, which gives no documented way to keep queries off its write queue:
// an upgrade that drops what `throttleQueriesApart` relies on fails here.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createAppClient, getInstallationClient } from "../src/auth/app";
import { createUserOctokit } from "../src/auth/oauth";
import {
  isGraphqlQuery,
  QUERY_SPACING_MS,
  SAVED_QUERY_TURNS,
} from "../src/auth/throttle";
import {
  makeAppConfig,
  MINT_OK,
  MINT_PATH,
  requireInstallationId,
} from "./client/helpers";

const WRITE_SPACING_MS = 1_000;
const NOTIFYING_WRITE_SPACING_MS = 3_000;
const MAX_CONCURRENT_CALLS = 10;
const RETRY_AFTER_SECONDS = 5;
/** The plugin waits a whole second past the reset it was told. */
const RESET_WAIT_SECONDS = RETRY_AFTER_SECONDS + 1;
const MS_PER_SECOND = 1_000;
/** Bottleneck hops through zero-delay timers, each a millisecond when faked. */
const LIMITER_HOPS_MS = 200;

const QUERY = "query Viewer { viewer { login } }";
const MUTATION =
  "mutation Resolve { resolveReviewThread { clientMutationId } }";
const COMMENT_ROUTE =
  "POST /repos/{owner}/{repo}/issues/{issue_number}/comments";
const COMMENT = { owner: "acme", repo: "widget", issue_number: 1, body: "hi" };

interface SentCall {
  readonly name: string;
  readonly atMs: number;
}

interface GitHubStub {
  readonly fetch: typeof fetch;
  readonly sent: SentCall[];
  /** Answers the oldest call still held. */
  readonly answerNext: () => void;
}

function readCallName(url: URL, init: RequestInit | undefined): string {
  if (url.pathname !== "/graphql") {
    return `${init?.method ?? "GET"} ${url.pathname}`;
  }
  const body = typeof init?.body === "string" ? init.body : "";
  return body.includes(MUTATION) ? "mutation" : "query";
}

function makeOkAnswer(): Response {
  return Response.json({ data: {} });
}

/** Records every call and holds it until `answerNext`. */
function stubHoldingGitHub(): GitHubStub {
  const sent: SentCall[] = [];
  const held: (() => void)[] = [];
  return {
    sent,
    answerNext: () => held.shift()?.(),
    fetch: (input, init) => {
      const url = new URL(input instanceof Request ? input.url : input);
      sent.push({ name: readCallName(url, init), atMs: Date.now() });
      return new Promise((resolve) => {
        held.push(() => resolve(makeOkAnswer()));
      });
    },
  };
}

/** Records every call and answers it at once, the last answer repeating. */
function stubAnsweringGitHub(
  ...answers: readonly [() => Response, ...(() => Response)[]]
): Pick<GitHubStub, "fetch" | "sent"> {
  const sent: SentCall[] = [];
  return {
    sent,
    fetch: async (input, init) => {
      const url = new URL(input instanceof Request ? input.url : input);
      const answer = answers[sent.length] ?? answers.at(-1);
      sent.push({ name: readCallName(url, init), atMs: Date.now() });
      return answer?.() ?? makeOkAnswer();
    },
  };
}

let tokensMade = 0;

/** octokit's limiters outlive a test, so each one takes a token of its own. */
function makeToken(): string {
  tokensMade += 1;
  return `ghu_throttle_${tokensMade}`;
}

function listNames(sent: readonly SentCall[]): string[] {
  return sent.map((call) => call.name);
}

/** Seconds between one call and the next, rounded to drop limiter hops. */
function measureGapsInSeconds(sent: readonly SentCall[]): number[] {
  return sent.slice(1).map((call, index) => {
    const gapMs = call.atMs - (sent[index]?.atMs ?? 0);
    return Math.round(gapMs / MS_PER_SECOND);
  });
}

/** Runs whatever no limiter holds back. */
async function settleLimiters(): Promise<void> {
  await vi.advanceTimersByTimeAsync(LIMITER_HOPS_MS);
}

function makePrimaryLimitAnswer(): Response {
  const resetAt = Math.floor(Date.now() / 1_000) + RETRY_AFTER_SECONDS;
  return Response.json(
    { errors: [{ type: "RATE_LIMITED", message: "API rate limit exceeded" }] },
    { headers: { "x-ratelimit-reset": String(resetAt) } },
  );
}

function makeSecondaryLimitAnswer(): Response {
  return Response.json(
    { message: "You have exceeded a secondary rate limit" },
    { status: 403, headers: { "retry-after": String(RETRY_AFTER_SECONDS) } },
  );
}

beforeEach(() => {
  vi.useFakeTimers({ now: new Date("2026-12-25T00:00:00Z") });
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("createUserOctokit throttle", () => {
  it("sends queries without one waiting for another", async () => {
    const github = stubHoldingGitHub();
    const octokit = createUserOctokit(makeToken(), { fetch: github.fetch });

    for (let index = 0; index < 5; index += 1) {
      void octokit.graphql(QUERY);
    }
    await settleLimiters();

    expect(github.sent).toHaveLength(5);
  });

  it("keeps two mutations a second apart", async () => {
    const github = stubHoldingGitHub();
    const octokit = createUserOctokit(makeToken(), { fetch: github.fetch });

    void octokit.graphql(MUTATION);
    void octokit.graphql(MUTATION);
    await settleLimiters();
    const sentAtOnce = github.sent.length;
    await vi.advanceTimersByTimeAsync(WRITE_SPACING_MS);

    expect(sentAtOnce).toBe(1);
    expect(github.sent).toHaveLength(2);
  });

  it("sends a query past queued mutations, and their spacing holds", async () => {
    const github = stubHoldingGitHub();
    const octokit = createUserOctokit(makeToken(), { fetch: github.fetch });

    void octokit.graphql(MUTATION);
    void octokit.graphql(MUTATION);
    void octokit.graphql(QUERY);
    await settleLimiters();
    const sentAtOnce = listNames(github.sent).toSorted();
    await vi.advanceTimersByTimeAsync(WRITE_SPACING_MS);

    expect(sentAtOnce).toEqual(["mutation", "query"]);
    expect(github.sent).toHaveLength(3);
    expect(github.sent.at(-1)?.name).toBe("mutation");
  });

  it("queues REST writes with mutations, across clients of one token", async () => {
    const token = makeToken();
    const github = stubAnsweringGitHub(makeOkAnswer);
    const first = createUserOctokit(token, { fetch: github.fetch });
    const second = createUserOctokit(token, { fetch: github.fetch });

    void first.graphql(MUTATION);
    void second.request("PATCH /repos/{owner}/{repo}", COMMENT);
    await settleLimiters();
    await vi.advanceTimersByTimeAsync(WRITE_SPACING_MS);

    expect(measureGapsInSeconds(github.sent)).toEqual([1]);
  });

  it("keeps writes that notify people three seconds apart", async () => {
    const github = stubAnsweringGitHub(makeOkAnswer);
    const octokit = createUserOctokit(makeToken(), { fetch: github.fetch });

    void octokit.request(COMMENT_ROUTE, COMMENT);
    void octokit.request(COMMENT_ROUTE, COMMENT);
    await settleLimiters();
    await vi.advanceTimersByTimeAsync(NOTIFYING_WRITE_SPACING_MS);

    expect(measureGapsInSeconds(github.sent)).toEqual([3]);
  });

  it("holds ten calls at once per token, queries and REST reads together", async () => {
    const token = makeToken();
    const github = stubHoldingGitHub();
    const first = createUserOctokit(token, { fetch: github.fetch });
    const second = createUserOctokit(token, { fetch: github.fetch });

    for (let index = 0; index < MAX_CONCURRENT_CALLS; index += 1) {
      void first.graphql(QUERY);
      void second.request("GET /user");
    }
    await settleLimiters();
    const sentAtOnce = github.sent.length;
    github.answerNext();
    await settleLimiters();

    expect(sentAtOnce).toBe(MAX_CONCURRENT_CALLS);
    expect(github.sent).toHaveLength(MAX_CONCURRENT_CALLS + 1);
  });

  it("paces queries a second apart once the saved turns are spent", async () => {
    const token = makeToken();
    const github = stubAnsweringGitHub(makeOkAnswer);
    const octokit = createUserOctokit(token, { fetch: github.fetch });
    const extraQueries = 3;

    for (let index = 0; index < SAVED_QUERY_TURNS + extraQueries; index += 1) {
      void octokit.graphql(QUERY);
    }
    await settleLimiters();
    const sentAtOnce = github.sent.length;
    await vi.advanceTimersByTimeAsync(extraQueries * QUERY_SPACING_MS);

    const paced = github.sent.slice(SAVED_QUERY_TURNS);
    expect(sentAtOnce).toBe(SAVED_QUERY_TURNS);
    expect(github.sent).toHaveLength(SAVED_QUERY_TURNS + extraQueries);
    expect(measureGapsInSeconds(paced)).toEqual([1, 1]);
  });

  it("saves query turns per token, back to a minute's worth when quiet", async () => {
    const github = stubAnsweringGitHub(makeOkAnswer);
    const spent = createUserOctokit(makeToken(), { fetch: github.fetch });
    const other = createUserOctokit(makeToken(), { fetch: github.fetch });
    function sendEveryTurn(octokit: typeof spent) {
      for (let index = 0; index < SAVED_QUERY_TURNS; index += 1) {
        void octokit.graphql(QUERY);
      }
      return settleLimiters();
    }

    await sendEveryTurn(spent);
    await sendEveryTurn(other);
    const sentByBoth = github.sent.length;
    await vi.advanceTimersByTimeAsync(SAVED_QUERY_TURNS * QUERY_SPACING_MS);
    await sendEveryTurn(spent);

    expect(sentByBoth).toBe(2 * SAVED_QUERY_TURNS);
    expect(github.sent).toHaveLength(3 * SAVED_QUERY_TURNS);
  });

  it.each([
    ["query", "primary", QUERY, makePrimaryLimitAnswer, RESET_WAIT_SECONDS],
    [
      "mutation",
      "primary",
      MUTATION,
      makePrimaryLimitAnswer,
      RESET_WAIT_SECONDS,
    ],
    [
      "query",
      "secondary",
      QUERY,
      makeSecondaryLimitAnswer,
      RETRY_AFTER_SECONDS,
    ],
    [
      "mutation",
      "secondary",
      MUTATION,
      makeSecondaryLimitAnswer,
      RETRY_AFTER_SECONDS,
    ],
  ])(
    "retries a %s once after a %s limit, then gives up",
    async (_kind, _limit, document, answer, waitSeconds) => {
      const github = stubAnsweringGitHub(answer);
      const octokit = createUserOctokit(makeToken(), { fetch: github.fetch });

      const failure = octokit
        .graphql(document)
        .catch((error: unknown) => error);
      await vi.advanceTimersByTimeAsync(3 * waitSeconds * MS_PER_SECOND);

      expect(await failure).toBeInstanceOf(Error);
      expect(measureGapsInSeconds(github.sent)).toEqual([waitSeconds]);
    },
  );
});

describe("createAppClient throttle", () => {
  async function connectInstallation(github: Pick<GitHubStub, "fetch">) {
    const routed: typeof fetch = async (input, init) => {
      const url = new URL(input instanceof Request ? input.url : input);
      if (url.pathname === MINT_PATH) {
        return Response.json(MINT_OK.body, { status: MINT_OK.status });
      }
      if (url.pathname === "/rate_limit") {
        return makeOkAnswer();
      }
      return github.fetch(input, init);
    };
    vi.stubGlobal("fetch", routed);
    // Signing the App's JWT runs outside the fake clock, so mint before it.
    vi.useRealTimers();
    const installationId = requireInstallationId(99n);
    const app = createAppClient(makeAppConfig());
    const client = await getInstallationClient(app, installationId);
    await client.request("GET /rate_limit");
    vi.useFakeTimers();
    return client;
  }

  it("sends an installation's queries at once and spaces its mutations", async () => {
    const github = stubHoldingGitHub();
    const client = await connectInstallation(github);

    void client.graphql(MUTATION);
    void client.graphql(MUTATION);
    void client.graphql(QUERY);
    void client.graphql(QUERY);
    await settleLimiters();
    const sentAtOnce = listNames(github.sent).toSorted();
    await vi.advanceTimersByTimeAsync(WRITE_SPACING_MS);

    expect(sentAtOnce).toEqual(["mutation", "query", "query"]);
    expect(github.sent).toHaveLength(4);
  });

  it("warns of a rate limit and retries the query once", async () => {
    const warn = vi.fn();
    const github = stubAnsweringGitHub(makeSecondaryLimitAnswer, makeOkAnswer);
    const client = await connectInstallation(github);
    client.log.warn = warn;

    const answered = client.graphql(QUERY);
    await settleLimiters();
    await vi.advanceTimersByTimeAsync(RETRY_AFTER_SECONDS * MS_PER_SECOND);

    await expect(answered).resolves.toEqual({});
    expect(github.sent).toHaveLength(2);
    expect(warn).toHaveBeenCalledWith(
      "SecondaryRateLimit detected for request POST /graphql",
    );
  });
});

describe("isGraphqlQuery", () => {
  const FRAGMENT = "fragment Login on User { login }";

  it.each([
    ["a named query", QUERY],
    ["a query with no keyword", "{ viewer { login } }"],
    ["a byte order mark and blank lines", `\uFEFF\n\n  ${QUERY}`],
    ["a leading comment", `# who is asking\n${QUERY}`],
    ["a fragment first", `${FRAGMENT} ${QUERY}`],
    ["two queries", `${QUERY} query Other { viewer { id } }`],
  ])("reads %s as a query", (_shape, query) => {
    expect(isGraphqlQuery({ url: "/graphql", query })).toBe(true);
  });

  it.each([
    ["a mutation", MUTATION],
    ["a byte order mark before a mutation", `\uFEFF${MUTATION}`],
    ["a comment before a mutation", `# query\n${MUTATION}`],
    ["a fragment before a mutation", `${FRAGMENT} ${MUTATION}`],
    ["a query before a mutation", `${QUERY} ${MUTATION}`],
    ["a query that only mentions one", `# not a mutation\n${QUERY}`],
    ["no document", undefined],
  ])("reads %s as a write", (_shape, query) => {
    const options = { url: "/graphql", query, operationName: "Viewer" };
    expect(isGraphqlQuery(options)).toBe(false);
  });

  it("reads a call to any other route as a write", () => {
    const options = { url: "/repos/{owner}/{repo}", query: QUERY };
    expect(isGraphqlQuery(options)).toBe(false);
  });
});
