// The reviewer's open list read with held pages, on the real octokit: what is
// asked again, what a 304 may serve, and what a changed list costs.
import { describe, expect, it } from "vitest";
import { bindReviewerGitHub } from "../../src/client/reviewer";
import type { ReviewerRepoClient } from "../../src/client/types";
import type { HeldOpenPulls } from "../../src/index";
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
    const held: HeldOpenPulls = { pages: [] };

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
    const { answer } = await list.read({ pages: [] });

    expect(answer).toEqual(plain);
  });

  it("reads again only the page that changed", async () => {
    const list = arrangeList(250);
    const held: HeldOpenPulls = { pages: [] };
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
    const held: HeldOpenPulls = { pages: [] };
    await list.read(held);
    list.pulls.push({ number: 9_001, title: "Reopened" });

    const grown = await list.read(held);

    expect(grown.pages).toEqual(["1:304", "2:304", "3:200"]);
    expect(listNumbers(grown)).toHaveLength(201);
    expect(listNumbers(grown).at(-1)).toBe(9_001);
  });

  it("drops the pages a shorter list no longer has", async () => {
    const list = arrangeList(250);
    const held: HeldOpenPulls = { pages: [] };
    await list.read(held);
    list.pulls.length = 40;

    const shrunk = await list.read(held);

    expect(shrunk.pages).toEqual(["1:200"]);
    expect(listNumbers(shrunk)).toHaveLength(40);
    expect(held.pages).toHaveLength(1);
  });

  it("asks a renewed token's own question and serves only its answer", async () => {
    const list = arrangeList(150, NEW_TOKEN);
    const held: HeldOpenPulls = { pages: [] };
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
    const held: HeldOpenPulls = { pages: [] };
    await list.read(held);
    list.intercept = () => ({ status: 404, body: { message: "Not Found" } });

    const { answer } = await list.read(held);

    expect(answer).toMatchObject({ ok: false, error: { code: "not-found" } });
  });

  it("fails whole on a later page and keeps the last good pages", async () => {
    const list = arrangeList(150);
    const held: HeldOpenPulls = { pages: [] };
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
    const held: HeldOpenPulls = { pages: [] };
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

    const { answer } = await list.read({ pages: [] });

    expect(answer.ok).toBe(false);
  });

  it("asks in full again when GitHub sent no tag", async () => {
    const list = arrangeList(40);
    const held: HeldOpenPulls = { pages: [] };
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
