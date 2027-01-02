// @vitest-environment jsdom
// Pages that met a GitHub outage and recover by themselves: the real router
// and queries over a stubbed fetch.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  createMemoryHistory,
  createRouter,
  RouterProvider,
} from "@tanstack/react-router";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { QUICK_ANSWER_HEADER } from "contract";
import { HttpMethods } from "types/http";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ApiErrorCodes } from "@web/data/apiFetch";
import { ASK_AGAIN_DELAYS_MS } from "@web/hooks/useAskAgain";
import { routeTree } from "../../routeTree.gen";
import { buildViewerQueryOptions } from "../account/queries";
import { ViewerStates, type ViewerState } from "../account/types";
import { FIRST_LOAD_SETTLE_MS } from "../inbox/consts";
import { buildInboxQueryOptions } from "../inbox/queries";
import { wireInboxPageFixture } from "../inbox/test-utils";
import { InboxStates, type InboxState } from "../inbox/types";

const META_PATH = "/api/repos/424242/pulls/7";
const INBOX_PATH = "/api/inbox";
const GENERATE_PATH = "/api/generate";
/** Past every ask. */
const LONG_AFTER_MS = 30_000;
const EVERY_ASK = 1 + ASK_AGAIN_DELAYS_MS.length;
/** A pull request still waiting for its first brief, so the page needs no other read. */
const WIRE_META = {
  repoId: "424242",
  repoSlug: "octo/hello",
  prNumber: 7,
  title: "Fix the parser",
  state: "open",
  headSha: "b".repeat(40),
  briefAvailable: false,
  draft: false,
  viewerIsAuthor: false,
  viewerCanResolve: false,
  viewerCanPush: false,
  generateEveryPush: false,
  appInstalled: true,
  behind: false,
  generation: {
    status: "running",
    attempts: 1,
    updatedAt: "2026-07-06T12:00:00.000Z",
  },
  updatedAt: "2026-07-06T12:00:00.000Z",
};

const VIEWER: ViewerState = {
  kind: ViewerStates.SIGNED_IN,
  login: "octocat",
  avatarUrl: "https://avatars.example/octocat.png",
  operator: false,
};

const fetchMock = vi.fn<typeof fetch>();

interface Outage {
  readonly path: string;
  /** How many reads of `path` fail before `answer` arrives. */
  readonly failures: number;
  readonly answer: object;
  readonly isRateLimit?: boolean;
}

/** The path a fetch asked for, without its query. */
function readPath(input: Parameters<typeof fetch>[0]): string {
  const url = input instanceof Request ? input.url : input;
  return new URL(url, "http://localhost").pathname;
}

/** As the api answers: early for a read that opted in, unless it is a rate limit. */
function stubOutage({ path, failures, answer, isRateLimit }: Outage): void {
  let asked = 0;
  fetchMock.mockImplementation(async (input, init) => {
    if (readPath(input) !== path) {
      const body = { error: "refused", code: "not-found" };
      return Response.json(body, { status: 404 });
    }
    asked += 1;
    if (asked > failures) {
      return Response.json(answer);
    }
    const isEarly =
      new Headers(init?.headers).has(QUICK_ANSWER_HEADER) && !isRateLimit;
    const headers = new Headers(isEarly ? { [QUICK_ANSWER_HEADER]: "1" } : {});
    const body = { error: "refused", code: "github-unavailable" };
    return Response.json(body, { status: 502, headers });
  });
}

/** How long the api asks GitHub before it answers a read that opted in. */
const EARLY_ANSWER_MS = 3_000;
/** An outage a waiting read outlasts. */
const SHORT_OUTAGE_MS = 8_000;

/** The Inbox under any filters: an early failure for a read that opted in, the list after a wait for any other. */
function stubShortInboxOutage(): void {
  const answerOthers = fetchMock.getMockImplementation();
  const endsAt = Date.now() + SHORT_OUTAGE_MS;
  fetchMock.mockImplementation(async (input, init) => {
    if (typeof input !== "string" || !input.startsWith(INBOX_PATH)) {
      return answerOthers?.(input, init) ?? new Response(null, { status: 404 });
    }
    const outageLeftMs = Math.max(endsAt - Date.now(), 0);
    const isEarly =
      new Headers(init?.headers).has(QUICK_ANSWER_HEADER) &&
      outageLeftMs > EARLY_ANSWER_MS;
    const waitMs = isEarly ? EARLY_ANSWER_MS : outageLeftMs;
    await new Promise((resolve) => setTimeout(resolve, waitMs));
    if (isEarly) {
      const body = { error: "refused", code: "github-unavailable" };
      const headers = { [QUICK_ANSWER_HEADER]: "1" };
      return Response.json(body, { status: 502, headers });
    }
    return Response.json(wireInboxPageFixture);
  });
}

/** Holds the paste box's submit until the returned function refuses it. */
function holdSubmit(): () => void {
  const answerOthers = fetchMock.getMockImplementation();
  let refuse: (response: Response) => void = () => {};
  const refusal = new Promise<Response>((resolve) => {
    refuse = resolve;
  });
  fetchMock.mockImplementation(async (input, init) => {
    if (input === GENERATE_PATH) {
      return refusal;
    }
    return answerOthers?.(input, init) ?? new Response(null, { status: 404 });
  });
  return () => refuse(Response.json({ code: "not-a-pr-url" }, { status: 400 }));
}

function countReads(path: string): number {
  return fetchMock.mock.calls.filter(([input]) => readPath(input) === path)
    .length;
}

async function openPage(path: string) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  queryClient.setQueryData(buildViewerQueryOptions().queryKey, VIEWER);
  const router = createRouter({
    routeTree,
    context: { queryClient },
    history: createMemoryHistory({ initialEntries: [path] }),
  });
  await router.load();
  await act(async () => {
    render(
      <QueryClientProvider client={queryClient}>
        <RouterProvider router={router} />
      </QueryClientProvider>,
    );
  });
  return { queryClient, router };
}

async function wait(ms: number): Promise<void> {
  await act(() => vi.advanceTimersByTimeAsync(ms));
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  cleanup();
  fetchMock.mockReset();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("a brief page opened during a GitHub outage", () => {
  const PAGE = "/repos/424242/pulls/7";

  it("shows the failure, then the page once GitHub is back", async () => {
    stubOutage({ path: META_PATH, failures: 2, answer: WIRE_META });
    await openPage(PAGE);
    expect(screen.getByTestId("pr-brief-error")).toBeDefined();

    await wait(LONG_AFTER_MS);

    expect(screen.queryByTestId("pr-brief-error")).toBeNull();
    expect(screen.getAllByText("Fix the parser").length).toBeGreaterThan(0);
    expect(screen.getByTestId("route-arrival").textContent).toMatch(
      /Fix the parser/,
    );
  });

  it("stops asking when the outage outlasts every ask", async () => {
    stubOutage({ path: META_PATH, failures: Infinity, answer: WIRE_META });
    await openPage(PAGE);

    await wait(LONG_AFTER_MS);

    expect(screen.getByTestId("pr-brief-error")).toBeDefined();
    expect(countReads(META_PATH)).toBe(EVERY_ASK);
    const methods = fetchMock.mock.calls.map(([, init]) => init?.method);
    expect(new Set(methods)).toEqual(new Set([HttpMethods.GET, undefined]));
  });

  it("does not ask again while GitHub is rate limiting", async () => {
    const outage = { failures: Infinity, answer: WIRE_META, isRateLimit: true };
    stubOutage({ path: META_PATH, ...outage });
    await openPage(PAGE);

    await wait(LONG_AFTER_MS);

    expect(countReads(META_PATH)).toBe(1);
  });
});

describe("an Inbox opened during a GitHub outage", () => {
  const FAILURE = "Briefs could not be loaded";

  it("shows the failure, then the list once GitHub is back", async () => {
    const answer = wireInboxPageFixture;
    stubOutage({ path: INBOX_PATH, failures: 2, answer });
    await openPage("/");
    expect(screen.getByText(FAILURE)).toBeDefined();

    await wait(LONG_AFTER_MS);

    expect(screen.queryByText(FAILURE)).toBeNull();
    expect(screen.getByText("Briefs loaded")).toBeDefined();
  });

  it("stops asking when the outage outlasts every ask", async () => {
    const answer = wireInboxPageFixture;
    stubOutage({ path: INBOX_PATH, failures: Infinity, answer });
    await openPage("/");

    await wait(LONG_AFTER_MS);

    expect(screen.getByText(FAILURE)).toBeDefined();
    expect(countReads(INBOX_PATH)).toBe(EVERY_ASK);
  });

  describe("with the paste box under the failure", () => {
    const TYPED_URL = "https://github.com/octo/hello/pull/7";
    const LIST_ROW = "Retry failed webhook deliveries";

    function getUrlField(): HTMLInputElement {
      return screen.getByRole("textbox", { name: "Pull request URL" });
    }

    function typeUrl(): HTMLInputElement {
      const field = getUrlField();
      act(() => field.focus());
      fireEvent.change(field, { target: { value: TYPED_URL } });
      return field;
    }

    beforeEach(() => {
      const answer = wireInboxPageFixture;
      stubOutage({ path: INBOX_PATH, failures: 2, answer });
    });

    it("brings the list and keeps the typed URL and its focus", async () => {
      await openPage("/");
      const field = typeUrl();

      await wait(LONG_AFTER_MS);

      expect(screen.queryByText(FAILURE)).toBeNull();
      expect(screen.getByText(LIST_ROW)).toBeDefined();
      expect(getUrlField().value).toBe(TYPED_URL);
      expect(document.activeElement).toBe(field);
      expect(screen.queryByRole("button", { name: "New brief" })).toBeNull();
    });

    it("shows a refusal that arrives after the list", async () => {
      const refuseSubmit = holdSubmit();
      await openPage("/");
      const field = typeUrl();
      fireEvent.submit(field.closest("form")!);

      await wait(LONG_AFTER_MS);
      expect(screen.getByText(LIST_ROW)).toBeDefined();
      expect(getUrlField().readOnly).toBe(true);
      await act(async () => refuseSubmit());

      expect(screen.getByRole("alert").textContent).toMatch(
        /look like a GitHub pull request URL/,
      );
      expect(getUrlField().value).toBe(TYPED_URL);
    });

    it("leaves an unused box behind for the list's New brief", async () => {
      await openPage("/");

      await wait(LONG_AFTER_MS);

      const urlField = screen.queryByRole("textbox", {
        name: "Pull request URL",
      });
      expect(urlField).toBeNull();
      expect(screen.getByRole("button", { name: "New brief" })).toBeDefined();
    });
  });
});

describe("an Inbox list on screen when a short GitHub outage starts", () => {
  const FAILURE = "Briefs could not be loaded";
  const LIST_ROW = "Retry failed webhook deliveries";

  function getSearchField(): HTMLInputElement {
    return screen.getByRole("searchbox", {
      name: "Search briefs by title or number",
    });
  }

  /** Steps through the outage, so a failure that shows only for a while is seen. */
  async function expectListThroughOutage(field: HTMLElement): Promise<void> {
    for (let waited = 0; waited < LONG_AFTER_MS; waited += 1_000) {
      await wait(1_000);
      expect(screen.queryByText(FAILURE)).toBeNull();
      expect(screen.getByText(LIST_ROW)).toBeDefined();
      expect(getSearchField()).toBe(field);
      expect(document.activeElement).toBe(field);
    }
  }

  beforeEach(() => {
    const answer = wireInboxPageFixture;
    stubOutage({ path: INBOX_PATH, failures: 0, answer });
  });

  it("keeps the list, the search field and its focus while a search waits", async () => {
    const { router } = await openPage("/");
    stubShortInboxOutage();
    const field = getSearchField();
    act(() => field.focus());
    fireEvent.change(field, { target: { value: "retry" } });

    await expectListThroughOutage(field);

    expect(router.state.location.search).toMatchObject({ q: "retry" });
    expect(field.value).toBe("retry");
  });

  it("reads again instead of showing a failure cached for the chosen filters", async () => {
    const { queryClient, router } = await openPage("/");
    const { queryKey } = buildInboxQueryOptions({ q: "retry" });
    const earlyFailure: InboxState = {
      kind: InboxStates.FAILED,
      code: ApiErrorCodes.GITHUB_UNAVAILABLE,
      gaveUpEarly: true,
    };
    queryClient.setQueryData(queryKey, earlyFailure);
    stubShortInboxOutage();
    const field = getSearchField();
    act(() => field.focus());
    fireEvent.change(field, { target: { value: "retry" } });

    await expectListThroughOutage(field);

    expect(router.state.location.search).toMatchObject({ q: "retry" });
  });
});

describe("the Inbox rows' entrance around a failed read", () => {
  const FAILURE = "Briefs could not be loaded";
  const ROWS = wireInboxPageFixture;
  const NO_ROWS = { ...ROWS, items: [], total: 0, repositories: [] };
  const INBOX_KEY = buildInboxQueryOptions({}).queryKey;
  /** Under the entrance's length, so the step that brings the list leaves an armed entrance armed. */
  const STEP_MS = FIRST_LOAD_SETTLE_MS / 2;

  /** The list's first-load mark, "true" while its rows are entering; absent with no list. */
  function readEntrance(): string | undefined {
    const lists = document.querySelector("[data-first-load]");
    return lists?.getAttribute("data-first-load") ?? undefined;
  }

  async function waitOutFailure(): Promise<void> {
    for (let waited = 0; waited < LONG_AFTER_MS; waited += STEP_MS) {
      if (screen.queryByText(FAILURE) === null) {
        return;
      }
      await wait(STEP_MS);
    }
  }

  /** Reads the list on screen once more; the first `failures` reads fail. */
  async function readAgain(
    queryClient: QueryClient,
    answer: object,
    failures = 0,
  ): Promise<void> {
    stubOutage({ path: INBOX_PATH, failures, answer });
    void queryClient.invalidateQueries({ queryKey: INBOX_KEY });
    await wait(STEP_MS);
  }

  it("arms the entrance on a first load that answers", async () => {
    stubOutage({ path: INBOX_PATH, failures: 0, answer: ROWS });

    await openPage("/");

    expect(readEntrance()).toBe("true");
  });

  it("shows the rows at once when they take a failed load's place", async () => {
    stubOutage({ path: INBOX_PATH, failures: 2, answer: ROWS });
    await openPage("/");
    expect(screen.getByText(FAILURE)).toBeDefined();

    await waitOutFailure();

    expect(readEntrance()).toBe("false");
  });

  it("arms the entrance when an empty Inbox gets its first rows", async () => {
    stubOutage({ path: INBOX_PATH, failures: 0, answer: NO_ROWS });
    const { queryClient } = await openPage("/");
    expect(readEntrance()).toBeUndefined();

    await readAgain(queryClient, ROWS);

    expect(readEntrance()).toBe("true");
  });

  it("arms the entrance for first rows after a recovery to an empty Inbox", async () => {
    stubOutage({ path: INBOX_PATH, failures: 2, answer: NO_ROWS });
    const { queryClient } = await openPage("/");
    await waitOutFailure();
    expect(screen.queryByText(FAILURE)).toBeNull();
    expect(readEntrance()).toBeUndefined();

    await readAgain(queryClient, ROWS);

    expect(readEntrance()).toBe("true");
  });

  it("keeps the list in place through a failed re-read and its recovery", async () => {
    stubOutage({ path: INBOX_PATH, failures: 0, answer: ROWS });
    const { queryClient } = await openPage("/");
    await wait(FIRST_LOAD_SETTLE_MS);
    const lists = document.querySelector("[data-first-load]");
    expect(readEntrance()).toBe("false");

    await readAgain(queryClient, ROWS, 1);
    expect(screen.getByTestId("failed-read")).toBeDefined();
    await readAgain(queryClient, ROWS);

    expect(screen.queryByTestId("failed-read")).toBeNull();
    expect(document.querySelector("[data-first-load]")).toBe(lists);
    expect(readEntrance()).toBe("false");
  });
});
