// The order and count of calls reaching GitHub under octokit's real throttle
// plugin, so an upgrade that queues or spaces calls another way fails here.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getInstallationClient, type AppClient } from "../src/auth/app";
import { createUserOctokit } from "../src/auth/oauth";
import {
  MAX_QUERIES_PER_WINDOW,
  MAX_WRITE_HOLD_MS,
  SLOW_QUERY_SPACING_MS,
} from "../src/auth/query-pace";
import { isGraphqlQuery } from "../src/auth/throttle";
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
const MINUTE_MS = 60_000;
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
  /** Answers the oldest call still held, with an empty success unless told. */
  readonly answerNext: (answer?: Response) => void;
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
  const held: ((answer: Response) => void)[] = [];
  return {
    sent,
    answerNext: (answer = makeOkAnswer()) => held.shift()?.(answer),
    fetch: (input, init) => {
      const url = new URL(input instanceof Request ? input.url : input);
      sent.push({ name: readCallName(url, init), atMs: Date.now() });
      return new Promise((resolve) => {
        held.push(resolve);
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

type UserOctokit = ReturnType<typeof createUserOctokit>;

function sendQuery(octokit: UserOctokit): Promise<unknown> {
  return octokit.graphql(QUERY);
}

function sendMutation(octokit: UserOctokit): Promise<unknown> {
  return octokit.graphql(MUTATION);
}

function sendRestRead(octokit: UserOctokit): Promise<unknown> {
  return octokit.request("GET /user");
}

function makePrimaryLimitAnswer(): Response {
  const resetAt = Math.floor(Date.now() / 1_000) + RETRY_AFTER_SECONDS;
  return Response.json(
    { errors: [{ type: "RATE_LIMITED", message: "API rate limit exceeded" }] },
    { headers: { "x-ratelimit-reset": String(resetAt) } },
  );
}

/** A REST call's primary limit, as the App's own token meets it. */
function makeAppPrimaryLimitAnswer(): Response {
  const resetAt = Math.floor(Date.now() / 1_000) + RETRY_AFTER_SECONDS;
  return Response.json(
    { message: "API rate limit exceeded" },
    {
      status: 403,
      headers: {
        "x-ratelimit-remaining": "0",
        "x-ratelimit-reset": String(resetAt),
      },
    },
  );
}

function makeSecondaryLimitAnswer(): Response {
  return Response.json(
    { message: "You have exceeded a secondary rate limit" },
    { status: 403, headers: { "retry-after": String(RETRY_AFTER_SECONDS) } },
  );
}

/** GitHub may word a query's secondary limit in a 200. */
function makeSecondaryLimitInOkAnswer(): Response {
  return Response.json(
    { errors: [{ message: "You have exceeded a secondary rate limit" }] },
    { headers: { "retry-after": String(RETRY_AFTER_SECONDS) } },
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

  it("holds a query until the mutations before it are answered", async () => {
    const github = stubHoldingGitHub();
    const octokit = createUserOctokit(makeToken(), { fetch: github.fetch });

    void octokit.graphql(MUTATION);
    void octokit.graphql(MUTATION);
    void octokit.graphql(QUERY);
    await settleLimiters();
    github.answerNext();
    await vi.advanceTimersByTimeAsync(WRITE_SPACING_MS);
    const sentBeforeAnswer = listNames(github.sent);
    github.answerNext();
    await settleLimiters();

    expect(sentBeforeAnswer).toEqual(["mutation", "mutation"]);
    expect(listNames(github.sent)).toEqual(["mutation", "mutation", "query"]);
  });

  it("holds a query behind a REST write of its own token only", async () => {
    const token = makeToken();
    const github = stubHoldingGitHub();
    const writer = createUserOctokit(token, { fetch: github.fetch });
    const reader = createUserOctokit(token, { fetch: github.fetch });
    const stranger = createUserOctokit(makeToken(), { fetch: github.fetch });

    void writer.request(COMMENT_ROUTE, COMMENT);
    void reader.graphql(QUERY);
    await settleLimiters();
    const sentByOwner = github.sent.length;
    void stranger.graphql(QUERY);
    await settleLimiters();
    const sentByBoth = listNames(github.sent);
    github.answerNext();
    await settleLimiters();

    expect(sentByOwner).toBe(1);
    expect(sentByBoth.at(-1)).toBe("query");
    expect(github.sent).toHaveLength(3);
  });

  it("holds no query behind a read or a token mint", async () => {
    const github = stubHoldingGitHub();
    const octokit = createUserOctokit(makeToken(), { fetch: github.fetch });
    const mint = { installation_id: 99 };

    void octokit.request("GET /user");
    void octokit.request(
      "POST /app/installations/{installation_id}/access_tokens",
      mint,
    );
    void octokit.graphql(QUERY);
    await settleLimiters();

    expect(github.sent).toHaveLength(3);
  });

  it("holds queries ten seconds in all behind a write GitHub never answers", async () => {
    const github = stubHoldingGitHub();
    const octokit = createUserOctokit(makeToken(), { fetch: github.fetch });

    void octokit.graphql(MUTATION);
    void octokit.graphql(QUERY);
    await vi.advanceTimersByTimeAsync(MAX_WRITE_HOLD_MS - LIMITER_HOPS_MS);
    const sentDuringHold = listNames(github.sent);
    await vi.advanceTimersByTimeAsync(2 * LIMITER_HOPS_MS);
    const sentAfterHold = listNames(github.sent);
    void octokit.graphql(QUERY);
    await settleLimiters();

    expect(sentDuringHold).toEqual(["mutation"]);
    expect(sentAfterHold).toEqual(["mutation", "query"]);
    expect(github.sent).toHaveLength(3);
  });

  it("holds a query behind a limited mutation's retry, not behind its wait", async () => {
    const github = stubHoldingGitHub();
    const octokit = createUserOctokit(makeToken(), { fetch: github.fetch });

    void octokit.graphql(MUTATION);
    await settleLimiters();
    void octokit.graphql(QUERY);
    github.answerNext(makeSecondaryLimitAnswer());
    await settleLimiters();
    const sentDuringWait = listNames(github.sent);
    github.answerNext();
    await vi.advanceTimersByTimeAsync(RETRY_AFTER_SECONDS * MS_PER_SECOND);
    void octokit.graphql(QUERY);
    await settleLimiters();
    const sentDuringRetry = listNames(github.sent);
    github.answerNext();
    await settleLimiters();

    expect(sentDuringWait).toEqual(["mutation", "query"]);
    expect(sentDuringRetry).toEqual(["mutation", "query", "mutation"]);
    expect(github.sent).toHaveLength(4);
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

  it("sends a minute's worth of queries at once, per token", async () => {
    const github = stubAnsweringGitHub(makeOkAnswer);
    const spent = createUserOctokit(makeToken(), { fetch: github.fetch });
    const other = createUserOctokit(makeToken(), { fetch: github.fetch });

    for (let index = 0; index <= MAX_QUERIES_PER_WINDOW; index += 1) {
      void spent.graphql(QUERY);
    }
    await settleLimiters();
    const sentAtOnce = github.sent.length;
    void other.graphql(QUERY);
    await settleLimiters();
    const sentByBoth = github.sent.length;
    await vi.advanceTimersByTimeAsync(MINUTE_MS);

    expect(sentAtOnce).toBe(MAX_QUERIES_PER_WINDOW);
    expect(sentByBoth).toBe(MAX_QUERIES_PER_WINDOW + 1);
    expect(github.sent).toHaveLength(MAX_QUERIES_PER_WINDOW + 2);
  });

  it.each([
    ["a query", "secondary", makeSecondaryLimitAnswer, sendQuery],
    ["a query", "primary", makePrimaryLimitAnswer, sendQuery],
    [
      "a query",
      "200-worded secondary",
      makeSecondaryLimitInOkAnswer,
      sendQuery,
    ],
    ["a mutation", "secondary", makeSecondaryLimitAnswer, sendMutation],
    ["a REST read", "secondary", makeSecondaryLimitAnswer, sendRestRead],
  ])(
    "spaces a token's queries for a while once %s meets a %s limit",
    async (_call, _limit, limitAnswer, sendLimited) => {
      const token = makeToken();
      const github = stubAnsweringGitHub(limitAnswer, makeOkAnswer);
      const limited = createUserOctokit(token, { fetch: github.fetch });
      const reader = createUserOctokit(token, { fetch: github.fetch });

      const settled = sendLimited(limited).catch(() => undefined);
      await vi.advanceTimersByTimeAsync(
        (RESET_WAIT_SECONDS + 1) * MS_PER_SECOND,
      );
      await settled;
      const sentBefore = github.sent.length;
      for (let index = 0; index < 4; index += 1) {
        void reader.graphql(QUERY);
      }
      await vi.advanceTimersByTimeAsync(4 * SLOW_QUERY_SPACING_MS);
      const spaced = github.sent.slice(sentBefore);
      await vi.advanceTimersByTimeAsync(MINUTE_MS);
      const sentBeforeBurst = github.sent.length;
      for (let index = 0; index < 4; index += 1) {
        void reader.graphql(QUERY);
      }
      await settleLimiters();

      expect(measureGapsInSeconds(spaced)).toEqual([1, 1, 1]);
      expect(github.sent).toHaveLength(sentBeforeBurst + 4);
    },
  );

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

type InstallationClient = Awaited<ReturnType<typeof getInstallationClient>>;

const INSTALLATION = 99;
const OTHER_INSTALLATION = 100;

describe("createAppClient throttle", () => {
  let clockAt = 0;

  afterEach(() => {
    clockAt = Date.now() + MINUTE_MS;
  });

  function routeAppCalls(github: Pick<GitHubStub, "fetch">): typeof fetch {
    const mintPath = MINT_PATH.replace(String(INSTALLATION), "\\d+");
    const answers: readonly [RegExp, () => Response][] = [
      [
        new RegExp(mintPath),
        () => Response.json(MINT_OK.body, { status: MINT_OK.status }),
      ],
      [/^\/rate_limit$/, makeOkAnswer],
      [/^\/app\/installations$/, () => Response.json([{ id: INSTALLATION }])],
      [/^\/installation\/repositories$/, () => Response.json([{ id: 1 }])],
    ];
    return async (input, init) => {
      const url = new URL(input instanceof Request ? input.url : input);
      const answer = answers.find(([path]) => path.test(url.pathname));
      return answer?.[1]() ?? github.fetch(input, init);
    };
  }

  /**
   * Hands `connect` an App no other test has slowed or spent. Signing the App's
   * JWT runs outside the fake clock, so whatever mints belongs in `connect`.
   * octokit's own limiters outlive a test, so the clock never goes back.
   */
  async function connectApp<Connected>(
    github: Pick<GitHubStub, "fetch">,
    connect: (app: AppClient) => Promise<Connected>,
  ): Promise<Connected> {
    const now = Math.max(Date.now(), clockAt);
    vi.useRealTimers();
    vi.setSystemTime(now);
    vi.stubGlobal("fetch", routeAppCalls(github));
    vi.resetModules();
    const auth = await import("../src/auth/app");
    const connected = await connect(auth.createAppClient(makeAppConfig()));
    vi.useFakeTimers({ now });
    return connected;
  }

  async function connectInstallation(
    app: AppClient,
    installation = INSTALLATION,
  ): Promise<InstallationClient> {
    const installationId = requireInstallationId(BigInt(installation));
    const client = await getInstallationClient(app, installationId);
    await client.request("GET /rate_limit");
    return client;
  }

  async function connectTwo(app: AppClient) {
    const own = await connectInstallation(app);
    const other = await connectInstallation(app, OTHER_INSTALLATION);
    return { app, own, other };
  }

  /** An unanswered call would keep one of the App's ten places from the next test. */
  async function answerEvery(github: GitHubStub, calls: number) {
    for (let index = 0; index < calls; index += 1) {
      github.answerNext();
      await settleLimiters();
    }
  }

  function sendQueries(client: InstallationClient, count: number): void {
    for (let index = 0; index < count; index += 1) {
      void client.graphql(QUERY);
    }
  }

  it("sends an installation's queries at once and spaces its mutations", async () => {
    const github = stubHoldingGitHub();
    const client = await connectApp(github, connectInstallation);

    void client.graphql(QUERY);
    void client.graphql(QUERY);
    void client.graphql(MUTATION);
    void client.graphql(MUTATION);
    await settleLimiters();
    const sentAtOnce = listNames(github.sent).toSorted();
    await vi.advanceTimersByTimeAsync(WRITE_SPACING_MS);
    await answerEvery(github, 4);

    expect(sentAtOnce).toEqual(["mutation", "query", "query"]);
    expect(github.sent).toHaveLength(4);
  });

  it("warns of a rate limit and retries the query once", async () => {
    const warn = vi.fn();
    const github = stubAnsweringGitHub(makeSecondaryLimitAnswer, makeOkAnswer);
    const client = await connectApp(github, connectInstallation);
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

  it("gives each installation a minute's worth of queries of its own", async () => {
    const github = stubAnsweringGitHub(makeOkAnswer);
    const { own, other } = await connectApp(github, connectTwo);
    sendQueries(own, 1);
    await settleLimiters();

    sendQueries(own, MAX_QUERIES_PER_WINDOW);
    sendQueries(other, MAX_QUERIES_PER_WINDOW + 1);
    await vi.advanceTimersByTimeAsync(2 * LIMITER_HOPS_MS);
    const sentAtOnce = github.sent.length;
    await vi.advanceTimersByTimeAsync(MINUTE_MS);

    expect(sentAtOnce).toBe(2 * MAX_QUERIES_PER_WINDOW);
    expect(github.sent).toHaveLength(2 * MAX_QUERIES_PER_WINDOW + 2);
  });

  it("keeps to one installation's share in all while GitHub is slow", async () => {
    const slow = stubHoldingGitHub();
    const quick = stubAnsweringGitHub(makeOkAnswer);
    const github = { fetch: slow.fetch };
    const { own, other } = await connectApp(
      { fetch: (input, init) => github.fetch(input, init) },
      connectTwo,
    );
    void own.graphql(QUERY);
    await vi.waitFor(() => expect(slow.sent).toHaveLength(1));
    await vi.advanceTimersByTimeAsync(2 * MS_PER_SECOND);
    slow.answerNext();
    await settleLimiters();

    github.fetch = quick.fetch;
    sendQueries(own, MAX_QUERIES_PER_WINDOW / 2);
    sendQueries(other, MAX_QUERIES_PER_WINDOW);
    await vi.advanceTimersByTimeAsync(2 * LIMITER_HOPS_MS);
    const sentAtOnce = slow.sent.length + quick.sent.length;
    await vi.advanceTimersByTimeAsync(MINUTE_MS);

    expect(sentAtOnce).toBe(MAX_QUERIES_PER_WINDOW);
    expect(quick.sent).toHaveLength(1.5 * MAX_QUERIES_PER_WINDOW);
  });

  async function connectWebhookClient(
    app: AppClient,
  ): Promise<InstallationClient> {
    const { promise, resolve } = Promise.withResolvers<InstallationClient>();
    app.webhooks.on("installation.created", ({ octokit }) => {
      resolve(octokit as InstallationClient);
    });
    await app.webhooks.receive({
      id: "delivery",
      name: "installation",
      payload: { action: "created", installation: { id: INSTALLATION } },
    } as Parameters<typeof app.webhooks.receive>[0]);
    return promise;
  }

  async function connectWalkedClient(
    app: AppClient,
  ): Promise<InstallationClient> {
    const walk = app.eachRepository.iterator()[Symbol.asyncIterator]();
    const { value } = await walk.next();
    return value.octokit as InstallationClient;
  }

  it.each([
    ["getInstallationClient", connectInstallation],
    ["a webhook event", connectWebhookClient],
    ["eachRepository", connectWalkedClient],
  ])(
    "counts queries of the client %s makes on its installation",
    async (_maker, connect) => {
      const github = stubAnsweringGitHub(makeOkAnswer);
      const { made, own, other } = await connectApp(github, async (app) => {
        const madeClient = await connect(app);
        await madeClient.request("GET /rate_limit");
        return { ...(await connectTwo(app)), made: madeClient };
      });

      sendQueries(made, MAX_QUERIES_PER_WINDOW);
      sendQueries(own, 1);
      await settleLimiters();
      const sentByOwn = github.sent.length;
      sendQueries(other, 1);
      await settleLimiters();

      expect(sentByOwn).toBe(MAX_QUERIES_PER_WINDOW);
      expect(github.sent).toHaveLength(MAX_QUERIES_PER_WINDOW + 1);
    },
  );

  it("spaces the writes of two installations in one queue", async () => {
    const github = stubAnsweringGitHub(makeOkAnswer);
    const { own, other } = await connectApp(github, connectTwo);

    void own.graphql(MUTATION);
    void other.graphql(MUTATION);
    await settleLimiters();
    const sentAtOnce = github.sent.length;
    await vi.advanceTimersByTimeAsync(WRITE_SPACING_MS);

    expect(sentAtOnce).toBe(1);
    expect(measureGapsInSeconds(github.sent)).toEqual([1]);
  });

  it("holds a query behind the writes of its own installation only", async () => {
    const github = stubHoldingGitHub();
    const { own, other } = await connectApp(github, connectTwo);

    void own.graphql(MUTATION);
    void own.graphql(QUERY);
    await settleLimiters();
    const sentByOwn = listNames(github.sent);
    void other.graphql(QUERY);
    await settleLimiters();
    const sentByBoth = listNames(github.sent);
    await answerEvery(github, 3);

    expect(sentByOwn).toEqual(["mutation"]);
    expect(sentByBoth).toEqual(["mutation", "query"]);
    expect(github.sent).toHaveLength(3);
  });

  it("holds ten calls at once across installations", async () => {
    const github = stubHoldingGitHub();
    const { own, other } = await connectApp(github, connectTwo);

    sendQueries(own, MAX_CONCURRENT_CALLS);
    sendQueries(other, MAX_CONCURRENT_CALLS);
    await settleLimiters();
    const sentAtOnce = github.sent.length;
    await answerEvery(github, 2 * MAX_CONCURRENT_CALLS);

    expect(sentAtOnce).toBe(MAX_CONCURRENT_CALLS);
    expect(github.sent).toHaveLength(2 * MAX_CONCURRENT_CALLS);
  });

  /** What two installations send at once, four queries each: one is a queue. */
  const ONE_QUEUE = 1;
  const OWN_QUEUE_SLOWED = 1 + 4;

  it.each([
    [
      "an installation's primary limit slows its own queries",
      makePrimaryLimitAnswer,
      "own",
      OWN_QUEUE_SLOWED,
    ],
    [
      "an installation's secondary limit slows every installation",
      makeSecondaryLimitAnswer,
      "own",
      ONE_QUEUE,
    ],
    [
      "a 200-worded secondary limit slows every installation",
      makeSecondaryLimitInOkAnswer,
      "own",
      ONE_QUEUE,
    ],
    [
      "a primary limit on the App's own token slows every installation",
      makeAppPrimaryLimitAnswer,
      "app",
      ONE_QUEUE,
    ],
  ] as const)("%s", async (_title, limitAnswer, limited, expectedAtOnce) => {
    const github = stubAnsweringGitHub(limitAnswer, makeOkAnswer);
    const { app, own, other } = await connectApp(github, connectTwo);
    const sendLimited = {
      own: () => own.graphql(QUERY),
      app: () => app.octokit.request("GET /app"),
    }[limited];

    const onSettled = vi.fn();
    void sendLimited().then(onSettled, onSettled);
    await vi.waitFor(() => expect(github.sent).toHaveLength(1));
    await vi.advanceTimersByTimeAsync((RESET_WAIT_SECONDS + 1) * MS_PER_SECOND);
    await vi.waitFor(() => expect(onSettled).toHaveBeenCalledOnce());
    const sentBefore = github.sent.length;
    sendQueries(own, 4);
    sendQueries(other, 4);
    await settleLimiters();
    const sentAtOnce = github.sent.length - sentBefore;
    await vi.advanceTimersByTimeAsync(8 * SLOW_QUERY_SPACING_MS);

    expect(sentAtOnce).toBe(expectedAtOnce);
    expect(github.sent).toHaveLength(sentBefore + 8);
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
