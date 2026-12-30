// The reviewer's open list read with held pages, on the real octokit: what is
// asked again, what a 304 may serve, and what a changed list costs.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { bindReviewerGitHub } from "../../src/client/reviewer";
import type { ReviewerRepoClient } from "../../src/client/types";
import { createHeldOpenPulls, type HeldOpenPulls } from "../../src/index";
import {
  OLD_TOKEN,
  REPO,
  UNAUTHORIZED,
  formatTokenAuthorization,
  makeLogger,
  makeOctokitFactory,
  stubCredential,
  stubGitHubFetch,
  type RecordedRequest,
  type StubResponse,
} from "./helpers";

const NEW_TOKEN = "ghu_new";
const PAGE_SIZE = 100;
const FORBIDDEN = { status: 403, body: { message: "Forbidden" } };

interface StubPull {
  readonly number: number;
  title: string;
}

function makeListedPull({ number, title }: StubPull): unknown {
  const repo = { name: "widgets", owner: { login: "acme" } };
  return {
    number,
    title,
    draft: false,
    head: { ref: `feature/${String(number)}`, repo },
    base: { ref: "main", repo },
  };
}

/** Newest first, as GitHub lists them. */
function makePulls(count: number): StubPull[] {
  return Array.from({ length: count }, (_, index) => {
    const number = count - index;
    return { number, title: `PR ${String(number)}` };
  });
}

function readPageNumber(request: RecordedRequest): number {
  return Number(new URLSearchParams(request.search).get("page"));
}

/**
 * GitHub's list endpoint over a live array. A tag covers one page's body and
 * the token that asked, so no tag can match under another token.
 */
function answerFromList(
  pulls: readonly StubPull[],
  request: RecordedRequest,
): StubResponse {
  const page = readPageNumber(request);
  const rows = pulls.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
  const body = rows.map(makeListedPull);
  const etag = `W/"${JSON.stringify([request.authorization, body])}"`;
  if (request.ifNoneMatch === etag) {
    return { status: 304, body: undefined, headers: { etag } };
  }
  const hasNext = pulls.length > page * PAGE_SIZE;
  const next = `<https://api.github.com/x?page=${String(page + 1)}>; rel="next"`;
  const link = hasNext ? next : "";
  return { status: 200, body, headers: { etag, link } };
}

interface ArrangedList {
  readonly pulls: StubPull[];
  readonly repo: ReviewerRepoClient;
  /** Sends the requests of one read and says what each page answered. */
  read(held: HeldOpenPulls): Promise<ListRead>;
  /** Answers instead of the list until it is cleared. */
  intercept:
    | ((request: RecordedRequest) => StubResponse | undefined)
    | undefined;
}

interface ListRead {
  readonly answer: Awaited<
    ReturnType<ReviewerRepoClient["listOpenPullRequests"]>
  >;
  /** `<page>:<status>` in the order asked. */
  readonly pages: readonly string[];
}

function arrangeList(count: number, renewed?: string): ArrangedList {
  const pulls = makePulls(count);
  let pages: string[] = [];
  const stub = stubGitHubFetch((request) => {
    const answer =
      arranged.intercept?.(request) ?? answerFromList(pulls, request);
    pages.push(`${String(readPageNumber(request))}:${String(answer.status)}`);
    return answer;
  });
  const github = bindReviewerGitHub(stubCredential(OLD_TOKEN, renewed), {
    log: makeLogger(),
    octokitFactory: makeOctokitFactory(stub),
  });
  const repo = github.forRepo(REPO);
  const arranged: ArrangedList = {
    pulls,
    repo,
    intercept: undefined,
    async read(held) {
      pages = [];
      const answer = await repo.listOpenPullRequests(held);
      return { answer, pages };
    },
  };
  return arranged;
}

function listNumbers({ answer }: ListRead): number[] {
  if (!answer.ok) {
    throw new Error(`the read failed: ${answer.error.code}`);
  }
  return answer.value.map((pull) => pull.number);
}

describe("listOpenPullRequests with held pages", () => {
  it("serves an unchanged list of 2,000 on nothing but 304s", async () => {
    const list = arrangeList(1_999);
    const held = createHeldOpenPulls();

    const first = await list.read(held);
    const second = await list.read(held);

    const pageNumbers = Array.from({ length: 20 }, (_, at) => String(at + 1));
    expect(first.pages).toEqual(pageNumbers.map((page) => `${page}:200`));
    expect(second.pages).toEqual(pageNumbers.map((page) => `${page}:304`));
    expect(second.answer).toEqual(first.answer);
    expect(listNumbers(second)).toEqual(list.pulls.map(({ number }) => number));
  });

  it("answers what the read without held pages answers", async () => {
    const list = arrangeList(250);

    const plain = await list.repo.listOpenPullRequests();
    const { answer } = await list.read(createHeldOpenPulls());

    expect(answer).toEqual(plain);
  });

  it("reads again only the page that changed", async () => {
    const list = arrangeList(250);
    const held = createHeldOpenPulls();
    await list.read(held);
    const renamed = list.pulls[120];
    if (renamed !== undefined) {
      renamed.title = "Renamed";
    }

    const { answer, pages } = await list.read(held);

    expect(pages).toEqual(["1:304", "2:200", "3:304"]);
    expect(answer.ok && answer.value[120]?.title).toBe("Renamed");
  });

  it("finds a page added behind a full last one that did not change", async () => {
    const list = arrangeList(200);
    const held = createHeldOpenPulls();
    await list.read(held);
    list.pulls.push({ number: 9_001, title: "Reopened" });

    const grown = await list.read(held);

    expect(grown.pages).toEqual(["1:304", "2:304", "3:200"]);
    expect(listNumbers(grown)).toHaveLength(201);
    expect(listNumbers(grown).at(-1)).toBe(9_001);
  });

  it("drops the pages a shorter list no longer has", async () => {
    const list = arrangeList(250);
    const held = createHeldOpenPulls();
    await list.read(held);
    list.pulls.length = 40;

    const shrunk = await list.read(held);

    expect(shrunk.pages).toEqual(["1:200"]);
    expect(listNumbers(shrunk)).toHaveLength(40);
    expect(held.pages).toHaveLength(1);
  });

  it("asks a renewed token's own question and serves only its answer", async () => {
    const list = arrangeList(150, NEW_TOKEN);
    const held = createHeldOpenPulls();
    await list.read(held);
    list.intercept = ({ authorization }) =>
      authorization === formatTokenAuthorization(OLD_TOKEN)
        ? UNAUTHORIZED
        : undefined;

    const renewed = await list.read(held);
    const later = await list.read(held);

    expect(renewed.pages).toEqual(["1:401", "1:200", "2:200"]);
    expect(listNumbers(renewed)).toHaveLength(150);
    expect(later.pages).toEqual(["1:304", "2:304"]);
  });

  it("answers the refusal, never the held list, once access is gone", async () => {
    const list = arrangeList(150);
    const held = createHeldOpenPulls();
    await list.read(held);
    list.intercept = () => ({ status: 404, body: { message: "Not Found" } });

    const { answer } = await list.read(held);

    expect(answer).toMatchObject({ ok: false, error: { code: "not-found" } });
  });

  it("fails whole on a later page and keeps the last good pages", async () => {
    const list = arrangeList(150);
    const held = createHeldOpenPulls();
    await list.read(held);
    const kept = held.pages;
    list.intercept = (request) =>
      readPageNumber(request) === 2 ? FORBIDDEN : undefined;

    const failed = await list.read(held);
    list.intercept = undefined;
    const recovered = await list.read(held);

    expect(failed.answer.ok).toBe(false);
    expect(held.pages).toEqual(kept);
    expect(recovered.pages).toEqual(["1:304", "2:304"]);
  });

  it("fails on a page that is not a list and keeps the last good pages", async () => {
    const list = arrangeList(150);
    const held = createHeldOpenPulls();
    await list.read(held);
    const kept = held.pages;
    list.intercept = () => ({ status: 200, body: [{ number: "twelve" }] });

    const { answer } = await list.read(held);

    expect(answer.ok).toBe(false);
    expect(kept).toHaveLength(2);
    expect(held.pages).toEqual(kept);
  });

  it("fails on a 304 to a page it does not hold", async () => {
    const list = arrangeList(150);
    list.intercept = () => ({ status: 304, body: undefined });

    const { answer } = await list.read(createHeldOpenPulls());

    expect(answer.ok).toBe(false);
  });

  it("asks in full again when GitHub sent no tag", async () => {
    const list = arrangeList(40);
    const held = createHeldOpenPulls();
    list.intercept = () => ({
      status: 200,
      body: list.pulls.map(makeListedPull),
    });
    await list.read(held);

    const { answer, pages } = await list.read(held);

    expect(pages).toEqual(["1:200"]);
    expect(answer.ok).toBe(true);
  });
});

/** The list under one viewer, changed between the reads in every way it can. */
const CHANGES: ReadonlyArray<(pulls: StubPull[]) => void> = [
  () => undefined,
  (pulls) => {
    const [first] = pulls;
    if (first !== undefined) {
      first.title = "Renamed";
    }
  },
  (pulls) => {
    pulls.unshift({ number: 9_001, title: "Opened" });
  },
  (pulls) => {
    pulls.push({ number: 9_002, title: "Reopened" });
  },
  (pulls) => {
    pulls.splice(150);
  },
  (pulls) => {
    pulls.splice(100);
  },
  (pulls) => {
    pulls.length = 0;
  },
];

type Tagger = (answer: StubResponse, asked: number) => StubResponse;

function withTag(answer: StubResponse, etag: string): StubResponse {
  return { ...answer, headers: { ...answer.headers, etag } };
}

/** What GitHub might do with its tags, short of answering 304 wrongly. */
const TAGGERS: ReadonlyArray<{ tags: string; tagger: Tagger }> = [
  {
    tags: "none",
    tagger: (answer) => ({
      ...answer,
      headers: { link: answer.headers?.["link"] ?? "" },
    }),
  },
  { tags: "a weak one over the page", tagger: (answer) => answer },
  {
    tags: "a strong one over the page",
    tagger: (answer) =>
      withTag(answer, (answer.headers?.["etag"] ?? "").replace("W/", "")),
  },
  {
    tags: "a new one on every answer",
    tagger: (answer, asked) => withTag(answer, `W/"${String(asked)}"`),
  },
];

describe("the held read against the plain one", () => {
  it.each(TAGGERS)(
    "answers the same at every change with $tags",
    async ({ tagger }) => {
      const list = arrangeList(199);
      const held = createHeldOpenPulls();
      let asked = 0;
      list.intercept = (request) => {
        asked += 1;
        const { ifNoneMatch, ...untagged } = request;
        const answer = tagger(answerFromList(list.pulls, untagged), asked);
        const isMatch =
          ifNoneMatch !== undefined && ifNoneMatch === answer.headers?.["etag"];
        return isMatch ? { ...answer, status: 304 } : answer;
      };

      for (const change of CHANGES) {
        change(list.pulls);
        const { answer } = await list.read(held);
        expect(answer).toEqual(await list.repo.listOpenPullRequests());
      }
    },
  );

  it("reads a next page a 304 names", async () => {
    const SHORT_PAGE = 30;
    const list = arrangeList(SHORT_PAGE);
    const held = createHeldOpenPulls();
    list.intercept = (request) => {
      const page = readPageNumber(request);
      const start = (page - 1) * SHORT_PAGE;
      const rows = list.pulls.slice(start, start + SHORT_PAGE);
      const body = rows.map(makeListedPull);
      const etag = JSON.stringify(rows);
      const hasNext = list.pulls.length > page * SHORT_PAGE;
      const link = hasNext ? '<https://api.github.com/x>; rel="next"' : "";
      const status = request.ifNoneMatch === etag ? 304 : 200;
      return { status, body, headers: { etag, link } };
    };
    await list.read(held);
    list.pulls.push({ number: 9_001, title: "Reopened" });

    const grown = await list.read(held);

    expect(grown.pages).toEqual(["1:304", "2:200"]);
    expect(listNumbers(grown).at(-1)).toBe(9_001);
  });

  it("fails on a 304 to a page asked for without a tag", async () => {
    const list = arrangeList(40);
    const held = createHeldOpenPulls();
    list.intercept = () => ({
      status: 200,
      body: list.pulls.map(makeListedPull),
    });
    await list.read(held);
    list.intercept = () => ({ status: 304, body: undefined });

    const { answer } = await list.read(held);

    expect(answer.ok).toBe(false);
  });
});

describe("a tag GitHub keeps past a change", () => {
  const POLL_MS = 30_000;
  const FULL_READ_AFTER_MS = 5 * 60_000;

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  function arrangeStuckList(tagOf: (body: unknown) => string): ArrangedList {
    const list = arrangeList(3);
    list.intercept = (request) => {
      const body = list.pulls.map(makeListedPull);
      const status = request.ifNoneMatch === undefined ? 200 : 304;
      return { status, body, headers: { etag: tagOf(body) } };
    };
    return list;
  }

  /** Polls until the change shows; how long that took. */
  async function measureStaleness(
    list: ArrangedList,
    held: HeldOpenPulls,
  ): Promise<number> {
    await list.read(held);
    vi.setSystemTime(Date.now() + POLL_MS);
    const changedAt = Date.now();
    list.pulls.length = 1;
    while (listNumbers(await list.read(held)).length > 1) {
      vi.setSystemTime(Date.now() + POLL_MS);
    }
    return Date.now() - changedAt;
  }

  it("is served no longer than the read in full that is due", async () => {
    const list = arrangeStuckList(JSON.stringify);
    const held = createHeldOpenPulls();

    const staleness = await measureStaleness(list, held);

    expect(staleness).toBeLessThanOrEqual(FULL_READ_AFTER_MS);
    expect(held.hasFalseTag).toBe(false);
  });

  it("is reported when the read in full finds it on another list", async () => {
    const list = arrangeStuckList(() => 'W/"always"');
    const held = createHeldOpenPulls();

    const staleness = await measureStaleness(list, held);

    expect(staleness).toBeLessThanOrEqual(FULL_READ_AFTER_MS);
    expect(held.hasFalseTag).toBe(true);
  });

  it("is not reported while the list stays as it was", async () => {
    const list = arrangeStuckList(() => 'W/"always"');
    const held = createHeldOpenPulls();

    await list.read(held);
    vi.setSystemTime(Date.now() + FULL_READ_AFTER_MS);
    const { pages } = await list.read(held);

    expect(pages).toEqual(["1:200"]);
    expect(held.hasFalseTag).toBe(false);
  });
});
