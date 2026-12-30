import {
  GitHubApiErrorCodes,
  RenewalFailureCodes,
  ReviewSubjectTypes,
  type ReviewerRepoClient,
} from "github";
import {
  FakeFailures,
  makeFakeGitHub,
  type FakeGitHub,
  type GitHubOperation,
} from "github/testing";
import type { Logger } from "logging";
import { startTestTracing, type TestTracing } from "logging/testing";
import type { ReviewDraftCommentRow } from "persistence";
import {
  CommentAnchorKinds,
  DiffSides,
  ReviewCommentSides,
  ReviewOutcomes,
} from "types";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  PR_NUMBER,
  REPO_SLUG,
  makeDraftCommentRow,
} from "../../../../../test/fixtures";
import { arrangeFakePullRequest } from "../../../../../test/reviewer-github";
import { THREADS_PER_REQUEST } from "./consts";
import { publishComment, publishReview } from "./index";
import type { ReviewPublishInput } from "./types";

const log: Logger = {
  error: vi.fn(),
  warn: vi.fn(),
  info: vi.fn(),
  debug: vi.fn(),
  child: () => log,
};

const PIN = { prNumber: PR_NUMBER, commitId: "a".repeat(40) };

let tracing: TestTracing | undefined;

afterEach(async () => {
  await tracing?.stop();
  tracing = undefined;
});
const [REPO_OWNER = "", REPO_NAME = ""] = REPO_SLUG.split("/");

const OPEN_DEADLINE = new Date(Date.now() + 60 * 60 * 1000);
const THREAD_DURATION_MS = 1000;

/** The viewer's client on the suites' repository, served by `fake`. */
function bindFakeRepoClient(fake: FakeGitHub): ReviewerRepoClient {
  const credential = {
    readToken: async () => ({ ok: true, value: "viewer-token" }) as const,
    renewToken: async () =>
      ({ ok: false, error: { code: RenewalFailureCodes.REFUSED } }) as const,
  };
  return fake
    .bindReviewerGitHub(credential, { log })
    .forRepo({ owner: REPO_OWNER, repo: REPO_NAME });
}

function makeFakeWithPullRequest(): FakeGitHub {
  const fake = makeFakeGitHub();
  arrangeFakePullRequest(fake, { repoId: 424242 });
  return fake;
}

function makeReviewInput(
  drafts: readonly ReviewDraftCommentRow[],
  writeDeadline = OPEN_DEADLINE,
): ReviewPublishInput {
  return {
    pin: PIN,
    reviewerId: 42n,
    recordPending: async () => true,
    recordDispatch: async () => true,
    outcome: ReviewOutcomes.COMMENT,
    body: "Submitted with MergeBrief",
    drafts,
    writeDeadline,
  };
}

const ANCHOR_FIELDS = [
  "path",
  "subjectType",
  "line",
  "side",
  "startLine",
  "startSide",
] as const;

function pickAnchorFields(input: object): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(input).filter(([key]) =>
      ANCHOR_FIELDS.some((field) => field === key),
    ),
  );
}

async function readCommentAnchor(
  draft: ReviewDraftCommentRow,
): Promise<Record<string, unknown>> {
  const fake = makeFakeWithPullRequest();
  await publishComment(bindFakeRepoClient(fake), PIN, draft);
  const [call] = fake.listCalls("createInlineReviewComment");
  const input = call?.input;
  if (typeof input !== "object" || input === null) {
    throw new Error("no inline comment posted");
  }
  return pickAnchorFields(input);
}

async function readThreadAnchor(
  draft: ReviewDraftCommentRow,
): Promise<Record<string, unknown>> {
  const fake = makeFakeWithPullRequest();
  const repo = bindFakeRepoClient(fake);
  await publishReview({ repo, log }, makeReviewInput([draft]));
  const [call] = fake.listCalls("addPullRequestReviewThread");
  const input = call?.input;
  if (typeof input !== "object" || input === null) {
    throw new Error("no thread posted");
  }
  const { subjectType, ...rest } = pickAnchorFields(input);
  if (subjectType === ReviewSubjectTypes.LINE) {
    return rest;
  }
  return { ...rest, subjectType };
}

describe("publish transports", () => {
  it("anchor a two-side range the same on both transports", async () => {
    const draft = makeDraftCommentRow({
      anchor: {
        kind: CommentAnchorKinds.LINE,
        file: "src/c.ts",
        side: DiffSides.NEW,
        startSide: DiffSides.OLD,
        startLine: 8,
        endLine: 9,
      },
    });
    const expected = {
      path: "src/c.ts",
      line: 9,
      side: ReviewCommentSides.RIGHT,
      startLine: 8,
      startSide: ReviewCommentSides.LEFT,
    };

    expect(await readCommentAnchor(draft)).toEqual(expected);
    expect(await readThreadAnchor(draft)).toEqual(expected);
  });

  it("anchor a File comment the same on both transports", async () => {
    const draft = makeDraftCommentRow({
      anchor: { kind: CommentAnchorKinds.FILE, file: "src/app.ts" },
    });
    const expected = {
      path: "src/app.ts",
      subjectType: ReviewSubjectTypes.FILE,
    };

    expect(await readCommentAnchor(draft)).toEqual(expected);
    expect(await readThreadAnchor(draft)).toEqual(expected);
  });
});

describe("publishComment", () => {
  it("wraps a publish denial whole with phase mutation", async () => {
    const fake = makeFakeWithPullRequest();
    fake.failOn("createInlineReviewComment", FakeFailures.FORBIDDEN);

    const result = await publishComment(
      bindFakeRepoClient(fake),
      PIN,
      makeDraftCommentRow(),
    );

    expect(result).toMatchObject({
      ok: false,
      error: {
        kind: "github-denied",
        phase: "mutation",
        error: { code: GitHubApiErrorCodes.FORBIDDEN },
      },
    });
  });
});

describe("publish spans", () => {
  it("fails the comment span when GitHub refuses the post", async () => {
    tracing = startTestTracing();
    const fake = makeFakeWithPullRequest();
    fake.failOn("createInlineReviewComment", FakeFailures.FORBIDDEN);

    await publishComment(bindFakeRepoClient(fake), PIN, makeDraftCommentRow());

    const [span] = tracing.readFinishedSpans();
    expect(span).toMatchObject({
      name: "github.publish_comment",
      failed: true,
    });
  });

  it("leaves the review span unfailed when the claim lapsed", async () => {
    tracing = startTestTracing();
    const fake = makeFakeWithPullRequest();
    const lapsed = new Date(Date.now() - 1);
    const input = makeReviewInput([makeDraftCommentRow()], lapsed);

    await publishReview({ repo: bindFakeRepoClient(fake), log }, input);

    const spans = tracing.readFinishedSpans();
    const review = spans.find((span) => span.name === "github.publish_review");
    expect(review?.failed).toBe(false);
  });
});

describe("publishReview", () => {
  it("discards the review unsent once the write deadline has passed", async () => {
    const fake = makeFakeWithPullRequest();
    const repo = bindFakeRepoClient(fake);

    const result = await publishReview(
      { repo, log },
      makeReviewInput([makeDraftCommentRow()], new Date(Date.now() - 1)),
    );

    expect(result).toEqual({ ok: false, error: { kind: "publish-expired" } });
    expect(fake.listCalls("submitPullRequestReview")).toEqual([]);
    expect(fake.listCalls("deletePendingPullRequestReview")).toHaveLength(1);
    expect(await repo.findPendingPullRequestReview(PR_NUMBER)).toEqual({
      ok: true,
      value: undefined,
    });
  });

  it("stops posting threads once the deadline passes mid-loop", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const startedAt = Date.now();
    const fake = makeFakeWithPullRequest();
    const client = bindFakeRepoClient(fake);
    const repo: ReviewerRepoClient = {
      ...client,
      async addPullRequestReviewThreads(inputs) {
        vi.setSystemTime(Date.now() + THREAD_DURATION_MS);
        return client.addPullRequestReviewThreads(inputs);
      },
    };
    const drafts = Array.from({ length: THREADS_PER_REQUEST * 2 }, () =>
      makeDraftCommentRow(),
    );

    try {
      const result = await publishReview(
        { repo, log },
        makeReviewInput(drafts, new Date(startedAt + THREAD_DURATION_MS)),
      );

      expect(result).toEqual({ ok: false, error: { kind: "publish-expired" } });
      expect(fake.listCalls("addPullRequestReviewThreads")).toHaveLength(1);
      expect(fake.listCalls("submitPullRequestReview")).toEqual([]);
      expect(fake.listCalls("deletePendingPullRequestReview")).toHaveLength(1);
    } finally {
      vi.useRealTimers();
    }
  });
});

/** The fake's client with one or more calls replaced. */
function bindOverriddenClient(
  fake: FakeGitHub,
  overrides: (client: ReviewerRepoClient) => Partial<ReviewerRepoClient>,
): ReviewerRepoClient {
  const client = bindFakeRepoClient(fake);
  return { ...client, ...overrides(client) };
}

const UNCONFIRMED = { ok: false, error: { kind: "submit-unconfirmed" } };

describe("publishReview when the reviewer writes on GitHub meanwhile", () => {
  const LOST_ANSWER = {
    code: GitHubApiErrorCodes.REQUEST_FAILED,
    message: "no answer",
  };
  const REFUSED = { code: GitHubApiErrorCodes.FORBIDDEN, message: "refused" };
  const HOUR_LIMIT = {
    code: GitHubApiErrorCodes.RATE_LIMITED,
    message: "limited",
    retryAfterSeconds: 3600,
  };
  const TYPED = "typed on GitHub";

  type ReviewStop = (
    client: ReviewerRepoClient,
    typeOnGitHub: () => Promise<void>,
  ) => {
    readonly calls?: Partial<ReviewerRepoClient>;
    readonly input?: Partial<ReviewPublishInput>;
  };

  /** A spent GraphQL limit refuses the look before the delete as well. */
  const LIMITED_LOOK: Partial<ReviewerRepoClient> = {
    async listPendingReviewComments() {
      return { ok: false, error: HOUR_LIMIT };
    },
  };

  const STOPS: Record<string, ReviewStop> = {
    "the claim is lost at once": (_client, typeOnGitHub) => ({
      input: {
        async recordPending() {
          await typeOnGitHub();
          return false;
        },
      },
    }),
    "a shared request fails": (client, typeOnGitHub) => ({
      calls: {
        async addPullRequestReviewThreads(inputs) {
          await client.addPullRequestReviewThreads(inputs);
          await typeOnGitHub();
          return { ok: false, error: LOST_ANSWER };
        },
      },
    }),
    "a shared request is refused": (_client, typeOnGitHub) => ({
      calls: {
        async addPullRequestReviewThreads() {
          await typeOnGitHub();
          return { ok: false, error: REFUSED };
        },
      },
    }),
    "a shared request throws": (_client, typeOnGitHub) => ({
      calls: {
        async addPullRequestReviewThreads() {
          await typeOnGitHub();
          throw new Error("thread post threw");
        },
      },
    }),
    "a shared request meets a rate limit": (client, typeOnGitHub) => ({
      calls: {
        ...LIMITED_LOOK,
        async addPullRequestReviewThreads(inputs) {
          await client.addPullRequestReviewThreads(inputs.slice(0, 2));
          await typeOnGitHub();
          return { ok: false, error: HOUR_LIMIT };
        },
      },
    }),
    "the read-back meets a rate limit": (_client, typeOnGitHub) => ({
      calls: {
        ...LIMITED_LOOK,
        async readPendingReviewThreads() {
          await typeOnGitHub();
          return { ok: false, error: HOUR_LIMIT };
        },
      },
    }),
    "the submit meets a rate limit": (_client, typeOnGitHub) => ({
      calls: {
        ...LIMITED_LOOK,
        async submitPullRequestReview() {
          await typeOnGitHub();
          return { ok: false, error: HOUR_LIMIT };
        },
      },
    }),
    "the read-back fails": (_client, typeOnGitHub) => ({
      calls: {
        async readPendingReviewThreads() {
          await typeOnGitHub();
          return { ok: false, error: LOST_ANSWER };
        },
      },
    }),
    "the claim is lost after the read-back": (_client, typeOnGitHub) => ({
      input: {
        async recordDispatch() {
          await typeOnGitHub();
          return false;
        },
      },
    }),
    "the submit is refused": (_client, typeOnGitHub) => ({
      calls: {
        async submitPullRequestReview() {
          await typeOnGitHub();
          return { ok: false, error: REFUSED };
        },
      },
    }),
  };

  it.each(Object.entries(STOPS))(
    "keeps their comment when %s",
    async (_case, stop) => {
      const fake = makeFakeWithPullRequest();
      const client = bindFakeRepoClient(fake);
      async function typeOnGitHub(): Promise<void> {
        const pending = await client.findPendingPullRequestReview(PR_NUMBER);
        expect.assert(pending.ok && pending.value);
        const { reviewNodeId } = pending.value;
        const subjectType = ReviewSubjectTypes.FILE;
        await client.addPullRequestReviewThread({
          reviewNodeId,
          subjectType,
          path: "src/a.ts",
          body: TYPED,
        });
      }
      const { calls, input } = stop(client, typeOnGitHub);
      const drafts = Array.from({ length: 3 }, () => makeDraftCommentRow());

      await publishReview(
        { repo: { ...client, ...calls }, log },
        { ...makeReviewInput(drafts), ...input },
      );

      expect(fake.listCalls("deletePendingPullRequestReview")).toEqual([]);
      const pending = await client.findPendingPullRequestReview(PR_NUMBER);
      expect.assert(pending.ok && pending.value);
      const { reviewNodeId } = pending.value;
      const held = await client.listPendingReviewComments(reviewNodeId);
      expect(held).toMatchObject({
        ok: true,
        value: expect.arrayContaining([{ path: "src/a.ts", body: TYPED }]),
      });
    },
  );

  it.each(Object.entries(STOPS))(
    "deletes the review it sent when %s",
    async (_case, stop) => {
      const fake = makeFakeWithPullRequest();
      const client = bindFakeRepoClient(fake);
      const { calls, input } = stop(client, async () => undefined);
      const drafts = Array.from({ length: 3 }, () => makeDraftCommentRow());

      const publishing = publishReview(
        { repo: { ...client, ...calls }, log },
        { ...makeReviewInput(drafts), ...input },
      );

      await publishing.catch(() => undefined);
      const pending = await client.findPendingPullRequestReview(PR_NUMBER);
      expect(pending).toEqual({ ok: true, value: undefined });
    },
  );

  it.each([
    [
      "answers a failure",
      async () => ({ ok: false, error: LOST_ANSWER }) as const,
    ],
    [
      "throws",
      async () => {
        throw new Error("look threw");
      },
    ],
  ])(
    "keeps a review it cannot look into, when the look %s",
    async (_case, listPendingReviewComments) => {
      const fake = makeFakeWithPullRequest();
      fake.failOn("addPullRequestReviewThread", FakeFailures.SERVER_ERROR);
      const repo = bindOverriddenClient(fake, () => ({
        listPendingReviewComments,
        listCommentsForReview: listPendingReviewComments,
      }));

      const result = await publishReview(
        { repo, log },
        makeReviewInput([makeDraftCommentRow()]),
      );

      expect(result).toEqual(UNCONFIRMED);
      expect(fake.listCalls("deletePendingPullRequestReview")).toEqual([]);
    },
  );

  it.each<{ stop: string; count: number; limited: GitHubOperation }>([
    { stop: "a lone thread", count: 1, limited: "addPullRequestReviewThread" },
    { stop: "the submit", count: 1, limited: "submitPullRequestReview" },
    { stop: "the read-back", count: 3, limited: "readPendingReviewThreads" },
  ])(
    "waits out a short rate limit on $stop before it looks",
    async ({ count, limited }) => {
      const fake = makeFakeWithPullRequest();
      const client = bindFakeRepoClient(fake);
      const retryAfterSeconds = 0.05;
      // A timer can fire just under its delay, so the limit ends before then.
      const limitMs = 40;
      let limitedUntil: number | undefined;
      const repo = new Proxy(client, {
        get(target, name, receiver) {
          const call: unknown = Reflect.get(target, name, receiver);
          return async (...input: unknown[]) => {
            if (name === limited) {
              limitedUntil ??= performance.now() + limitMs;
            }
            if (performance.now() < (limitedUntil ?? 0)) {
              return { ok: false, error: { ...HOUR_LIMIT, retryAfterSeconds } };
            }
            return (call as (...sent: unknown[]) => unknown)(...input);
          };
        },
      });
      const drafts = Array.from({ length: count }, () => makeDraftCommentRow());

      const result = await publishReview(
        { repo, log },
        makeReviewInput(drafts),
      );

      expect(result).not.toEqual(UNCONFIRMED);
      const pending = await client.findPendingPullRequestReview(PR_NUMBER);
      expect(pending).toEqual({ ok: true, value: undefined });
    },
  );

  it("frees the drafts when the reviewer discarded the review", async () => {
    const fake = makeFakeWithPullRequest();
    const repo = bindOverriddenClient(fake, (client) => ({
      async createPullRequestReview(pin) {
        const opened = await client.createPullRequestReview(pin);
        if (opened.ok) {
          const { reviewId } = opened.value;
          const prNumber = PR_NUMBER;
          await client.deletePendingPullRequestReview({ prNumber, reviewId });
        }
        return opened;
      },
    }));

    const result = await publishReview(
      { repo, log },
      makeReviewInput([makeDraftCommentRow()]),
    );

    expect(result).toMatchObject({
      ok: false,
      error: { error: { code: GitHubApiErrorCodes.NOT_FOUND } },
    });
  });
});

describe("publishReview when a call throws", () => {
  const threadThrow = new Error("thread post threw");

  function makeWarnLog(): Logger {
    const warnLog: Logger = {
      error: vi.fn(),
      warn: vi.fn(),
      info: vi.fn(),
      debug: vi.fn(),
      child: () => warnLog,
    };
    return warnLog;
  }

  function stubThrowingThreadPost(): Partial<ReviewerRepoClient> {
    return {
      async addPullRequestReviewThread() {
        throw threadThrow;
      },
    };
  }

  it("deletes the pending review and rethrows when a thread post throws", async () => {
    const fake = makeFakeWithPullRequest();
    const repo = bindOverriddenClient(fake, stubThrowingThreadPost);

    const published = publishReview(
      { repo, log },
      makeReviewInput([makeDraftCommentRow()]),
    );

    await expect(published).rejects.toBe(threadThrow);
    expect(fake.listCalls("submitPullRequestReview")).toEqual([]);
    expect(fake.listCalls("deletePendingPullRequestReview")).toHaveLength(1);
    expect(await repo.findPendingPullRequestReview(PR_NUMBER)).toEqual({
      ok: true,
      value: undefined,
    });
  });

  it("deletes only the pending review this run opened", async () => {
    const fake = makeFakeWithPullRequest();
    const openedIds: unknown[] = [];
    const repo = bindOverriddenClient(fake, (client) => ({
      ...stubThrowingThreadPost(),
      async createPullRequestReview(pin) {
        const opened = await client.createPullRequestReview(pin);
        if (opened.ok) {
          openedIds.push(opened.value.reviewId);
        }
        return opened;
      },
    }));

    const published = publishReview(
      { repo, log },
      makeReviewInput([makeDraftCommentRow()]),
    );

    await expect(published).rejects.toBe(threadThrow);
    expect(openedIds).toHaveLength(1);
    expect(
      fake.listCalls("deletePendingPullRequestReview").map((c) => c.input),
    ).toEqual([
      expect.objectContaining({ prNumber: PR_NUMBER, reviewId: openedIds[0] }),
    ]);
  });

  it("deletes nothing when opening the pending review throws", async () => {
    const fake = makeFakeWithPullRequest();
    const openThrow = new Error("create threw");
    const repo = bindOverriddenClient(fake, () => ({
      async createPullRequestReview() {
        throw openThrow;
      },
    }));

    const published = publishReview(
      { repo, log },
      makeReviewInput([makeDraftCommentRow()]),
    );

    await expect(published).rejects.toBe(openThrow);
    expect(fake.listCalls("deletePendingPullRequestReview")).toEqual([]);
  });

  it("keeps the pending review when the submit throws, since it may land", async () => {
    const fake = makeFakeWithPullRequest();
    const submitThrow = new Error("submit threw");
    const repo = bindOverriddenClient(fake, () => ({
      async submitPullRequestReview() {
        throw submitThrow;
      },
    }));

    const published = publishReview(
      { repo, log },
      makeReviewInput([makeDraftCommentRow()]),
    );

    await expect(published).rejects.toBe(submitThrow);
    expect(fake.listCalls("deletePendingPullRequestReview")).toEqual([]);
  });

  it("keeps the pending review when the landed check throws", async () => {
    const fake = makeFakeWithPullRequest();
    fake.failOn("submitPullRequestReview", FakeFailures.SERVER_ERROR);
    const checkThrow = new Error("landed check threw");
    const repo = bindOverriddenClient(fake, () => ({
      async listReviewsByAuthor() {
        throw checkThrow;
      },
    }));

    const published = publishReview(
      { repo, log },
      makeReviewInput([makeDraftCommentRow()]),
    );

    await expect(published).rejects.toBe(checkThrow);
    expect(fake.listCalls("deletePendingPullRequestReview")).toEqual([]);
  });

  it("stays unconfirmed when GitHub refuses the delete", async () => {
    const fake = makeFakeWithPullRequest();
    fake.failOn("deletePendingPullRequestReview", FakeFailures.SERVER_ERROR);
    const repo = bindOverriddenClient(fake, stubThrowingThreadPost);
    const warnLog = makeWarnLog();

    const published = publishReview(
      { repo, log: warnLog },
      makeReviewInput([makeDraftCommentRow()]),
    );

    expect(await published).toEqual(UNCONFIRMED);
    expect(fake.listCalls("deletePendingPullRequestReview")).toHaveLength(1);
    expect(warnLog.warn).toHaveBeenCalledTimes(1);
  });

  it("stays unconfirmed when the delete throws too", async () => {
    const fake = makeFakeWithPullRequest();
    const deleteThrow = new Error("delete threw");
    let deleteAttempts = 0;
    const repo = bindOverriddenClient(fake, () => ({
      ...stubThrowingThreadPost(),
      async deletePendingPullRequestReview() {
        deleteAttempts += 1;
        throw deleteThrow;
      },
    }));
    const warnLog = makeWarnLog();

    const published = publishReview(
      { repo, log: warnLog },
      makeReviewInput([makeDraftCommentRow()]),
    );

    expect(await published).toEqual(UNCONFIRMED);
    expect(deleteAttempts).toBe(1);
    expect(warnLog.warn).toHaveBeenCalledTimes(1);
  });

  it("stays unconfirmed when a refused thread's delete throws", async () => {
    const fake = makeFakeWithPullRequest();
    fake.failOn("addPullRequestReviewThread", FakeFailures.SERVER_ERROR);
    let deleteAttempts = 0;
    const repo = bindOverriddenClient(fake, () => ({
      async deletePendingPullRequestReview() {
        deleteAttempts += 1;
        throw new Error("delete threw");
      },
    }));

    const result = await publishReview(
      { repo, log: makeWarnLog() },
      makeReviewInput([makeDraftCommentRow()]),
    );

    expect(result).toEqual(UNCONFIRMED);
    expect(deleteAttempts).toBe(1);
  });

  it("deletes nothing on a submit that lands", async () => {
    const fake = makeFakeWithPullRequest();
    const repo = bindFakeRepoClient(fake);

    const result = await publishReview(
      { repo, log },
      makeReviewInput([makeDraftCommentRow()]),
    );

    expect(result).toMatchObject({ ok: true });
    expect(fake.listCalls("submitPullRequestReview")).toHaveLength(1);
    expect(fake.listCalls("deletePendingPullRequestReview")).toEqual([]);
  });
});
