// A whole submit through octokit as production builds it, retry plugin and
// throttle included, against a GitHub that ends a large request part way.
// The empty 504 and the resource-limit answer are copied from real ones.
import {
  RenewalFailureCodes,
  bindReviewerGitHub,
  createUserOctokit,
} from "github";
import { ReviewOutcomes } from "types/reviews";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { makeDraftCommentRow } from "../../../../../test/fixtures";
import { testLogger } from "../../../../../test/logging";
import { publishReview } from "./index";

const REPO = { owner: "acme", repo: "widgets" };
const PR_NUMBER = 7;
const DRAFT_COUNT = 12;
/** Longer than a submit takes with the throttle spacing its requests. */
const SUBMIT_DURATION_MS = 2 * 60 * 1000;

interface WireThread {
  readonly path: string;
  readonly body: string;
  readonly line: number;
  readonly side: string;
}

interface WireReview {
  readonly id: number;
  readonly nodeId: string;
  readonly threads: WireThread[];
}

interface GraphqlRequest {
  readonly query: string;
  readonly variables: Readonly<Record<string, unknown>>;
}

/** Answers one request for several threads, after attaching what it chooses. */
type AnswerThreads = (
  aliases: readonly string[],
  attach: (alias: string) => { thread: { id: string } },
) => Response;

function answerJson(body: unknown, status = 200): Response {
  return Response.json(body, { status });
}

/** One review at a time, as GitHub allows, with the threads it holds. */
class StubGitHub {
  readonly attachSizes: number[] = [];
  readonly submitted: WireReview[] = [];
  readonly #answerThreads: AnswerThreads;
  #pending: WireReview | undefined;
  #opened = 0;

  constructor(answerThreads: AnswerThreads) {
    this.#answerThreads = answerThreads;
  }

  readonly fetch = async (
    ...sent: Parameters<typeof fetch>
  ): Promise<Response> => {
    const request = new Request(...sent);
    const { method } = request;
    const { pathname } = new URL(request.url);
    if (pathname === "/graphql") {
      return this.#answerGraphql((await request.json()) as GraphqlRequest);
    }
    const reviews = `/repos/acme/widgets/pulls/${PR_NUMBER}/reviews`;
    const isCreate = method === "POST" && pathname === reviews;
    if (isCreate && this.#pending === undefined) {
      this.#opened += 1;
      const id = this.#opened;
      this.#pending = { id, nodeId: `PRR_${id}`, threads: [] };
      return answerJson({ id, node_id: this.#pending.nodeId });
    }
    const isDelete = method === "DELETE";
    if (isDelete && pathname === `${reviews}/${this.#pending?.id}`) {
      this.#pending = undefined;
      return answerJson({});
    }
    throw new Error(`unexpected request: ${method} ${pathname}`);
  };

  #answerGraphql({ query, variables }: GraphqlRequest): Response {
    const review = this.#pending;
    if (review === undefined) {
      throw new Error("no pending review");
    }
    const { threads, nodeId } = review;
    const attach = (alias: string) => {
      threads.push(variables[alias] as WireThread);
      return { thread: { id: String(threads.length - 1) } };
    };

    if (query.includes("mutation AddPullRequestReviewThreads(")) {
      const aliases = Object.keys(variables);
      this.attachSizes.push(aliases.length);
      return this.#answerThreads(aliases, attach);
    }
    if (query.includes("query PendingReviewThreads(")) {
      const ids = variables["threadIds"] as string[];
      return answerJson({ data: shapeReadBack(threads, ids) });
    }
    if (query.includes("query PendingReviewComments(")) {
      const nodes = threads.map(({ path, body }) => ({ path, body }));
      const pageInfo = { hasNextPage: false, endCursor: null };
      return answerJson({ data: { node: { comments: { pageInfo, nodes } } } });
    }
    if (query.includes("submitPullRequestReview")) {
      this.submitted.push(review);
      this.#pending = undefined;
      const submitPullRequestReview = { pullRequestReview: { id: nodeId } };
      return answerJson({ data: { submitPullRequestReview } });
    }
    throw new Error(`unexpected query: ${query}`);
  }
}

function shapeReadBack(
  threads: readonly WireThread[],
  threadIds: readonly string[],
) {
  const comments = threads.map(({ path, body }, index) => ({
    id: `PRRC_${index}`,
    fullDatabaseId: String(index + 1),
    path,
    body,
  }));
  const nodes = threadIds.map((threadId) => {
    const index = Number(threadId);
    const { path, body, line, side } = threads[index] as WireThread;
    return {
      path,
      subjectType: "LINE",
      diffSide: side,
      originalLine: line,
      startDiffSide: null,
      originalStartLine: null,
      comments: { nodes: [{ id: `PRRC_${index}`, body }] },
    };
  });
  const totalCount = comments.length;
  return { node: { comments: { totalCount, nodes: comments } }, nodes };
}

function attachAll(
  aliases: readonly string[],
  attach: Parameters<AnswerThreads>[1],
): Response {
  const entries = aliases.map((alias) => [alias, attach(alias)] as const);
  return answerJson({ data: Object.fromEntries(entries) });
}

const WORKABLE_SIZE = 5;

/** Every thread is attached, and still the answer is an empty 504. */
const answerGatewayTimeout: AnswerThreads = (aliases, attach) => {
  const answer = attachAll(aliases, attach);
  return aliases.length > WORKABLE_SIZE
    ? new Response(null, { status: 504 })
    : answer;
};

/** Every thread is attached, and the connection drops before the answer. */
const dropConnection: AnswerThreads = (aliases, attach) => {
  const answer = attachAll(aliases, attach);
  if (aliases.length > WORKABLE_SIZE) {
    throw new TypeError("fetch failed");
  }
  return answer;
};

/** The last three threads are reported unanswered, and one of them landed. */
const answerResourceLimit: AnswerThreads = (aliases, attach) => {
  if (aliases.length <= WORKABLE_SIZE) {
    return attachAll(aliases, attach);
  }
  const answered = aliases.slice(0, -3);
  const [landed = "", voided = "", missing = ""] = aliases.slice(-3);
  const data: Record<string, unknown> = {};
  for (const alias of answered) {
    data[alias] = attach(alias);
  }
  attach(landed);
  data[landed] = { thread: null };
  data[voided] = { thread: null };
  data[missing] = null;
  const errors = [landed, voided, missing].map((alias) => ({
    type: "RESOURCE_LIMITS_EXCEEDED",
    path: [alias],
    message: "Resource limits for this query exceeded.",
  }));
  return answerJson({ data, errors });
};

async function submitDrafts(github: StubGitHub, bodies: readonly string[]) {
  // The throttle queues by token, so each test brings its own.
  const token = `ghu_${crypto.randomUUID()}`;
  const credential = {
    readToken: async () => ({ ok: true, value: token }) as const,
    renewToken: async () =>
      ({ ok: false, error: { code: RenewalFailureCodes.REFUSED } }) as const,
  };
  const log = testLogger();
  const repo = bindReviewerGitHub(credential, {
    log,
    octokitFactory: (accessToken, options) =>
      createUserOctokit(accessToken, { ...options, fetch: github.fetch }),
  }).forRepo(REPO);

  return publishReview(
    { repo, log },
    {
      pin: { prNumber: PR_NUMBER, commitId: "a".repeat(40) },
      reviewerId: 42n,
      recordPending: async () => true,
      recordDispatch: async () => true,
      outcome: ReviewOutcomes.COMMENT,
      body: "Submitted with MergeBrief",
      drafts: bodies.map((body) => makeDraftCommentRow({ body })),
      writeDeadline: new Date(Date.now() + 60 * 60 * 1000),
    },
  );
}

describe("publishReview when GitHub cuts a large request off", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it.each([
    { answer: "with an empty 504", answerThreads: answerGatewayTimeout },
    { answer: "at its resource limit", answerThreads: answerResourceLimit },
    { answer: "that never arrives", answerThreads: dropConnection },
  ])(
    "posts every comment once after an answer $answer",
    async ({ answerThreads }) => {
      const github = new StubGitHub(answerThreads);
      const bodies = Array.from(
        { length: DRAFT_COUNT },
        (_unused, index) => `comment ${index}`,
      );

      const submitting = submitDrafts(github, bodies);
      await vi.advanceTimersByTimeAsync(SUBMIT_DURATION_MS);

      expect(await submitting).toMatchObject({
        ok: true,
        value: { commentsFolded: 0, commentsTotal: DRAFT_COUNT },
      });
      const posted = github.submitted.map(({ threads }) =>
        threads.map(({ body }) => body),
      );
      expect(posted).toEqual([bodies]);
      // The request that was cut off went out once, then the smaller ones.
      expect(github.attachSizes).toEqual([10, 5, 5, 2]);
    },
  );
});
