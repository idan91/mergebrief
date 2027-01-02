// @vitest-environment jsdom
// The session read through the real route: the loader reads it beside the
// Brief, so the FIRST paint is already marked, and when the read fails the
// Brief still renders, with writes off. Flat at the feature root for the same
// reason as its sibling route suites: a .test file under src/routes would
// trip route generation.
import {
  focusManager,
  QueryClient,
  QueryClientProvider,
} from "@tanstack/react-query";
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
  waitFor,
} from "@testing-library/react";
import { EXPECTED_VIEWER_HEADER } from "contract";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { buildViewerQueryOptions } from "@web/features/account/queries";
import { ViewerStates, type ViewerState } from "@web/features/account/types";
import { briefFixture } from "@web/features/brief/test-utils";
import { buildVersionQueryOptions } from "@web/features/version/queries";
import { VersionStates } from "@web/features/version/types";
import { routeTree } from "../../routeTree.gen";
import type { ReviewSessionPayload } from "../review/session";
import { emptySessionPayload } from "../review/session";
import {
  buildDbBriefContextQueryOptions,
  buildDbBriefLayoutQueryOptions,
  buildDbBriefQueryOptions,
  buildPrDiffQueryOptions,
  buildPrMetaQueryOptions,
} from "./queries";
import { holdRead } from "./test-utils";
import type { PrSummary } from "./types";

// The client leg of `apiFetch` is `fetch`, stubbing it is what puts this
// suite on the real wire path, parser included.
const fetchMock = vi.fn<typeof fetch>();

beforeEach(() => {
  vi.stubGlobal("fetch", fetchMock);
});

const REPO_ID = "424242";
const PR_NUMBER = 7;
const SPAN = { base: "base-1", head: "head-1" };

afterEach(() => {
  cleanup();
  fetchMock.mockReset();
});

function meta(): PrSummary {
  return {
    repoId: REPO_ID,
    repoSlug: "octo/hello",
    prNumber: PR_NUMBER,
    title: "t",
    state: "open",
    baseSha: SPAN.base,
    headSha: SPAN.head,
    briefAvailable: true,
    draft: false,
    viewerIsAuthor: false,
    viewerCanResolve: false,
    viewerCanPush: false,
    generateEveryPush: false,
    appInstalled: true,
    behind: false,
    generation: {
      status: "succeeded",
      attempts: 0,
      updatedAt: "2026-07-06T12:00:00.000Z",
    },
    updatedAt: "2026-07-06T12:00:00.000Z",
  };
}

/** The fixture's first chunk, read and carrying one draft comment. */
function workedSession(): ReviewSessionPayload {
  return {
    ...emptySessionPayload(),
    readMarks: ["chunk-a"],
    draftComments: [
      {
        id: "41",
        filePath: "src/leak.ts",
        kind: "line",
        side: "new",
        startLine: 10,
        endLine: 10,
        body: "the draft I already wrote",
        status: "draft",
      },
    ],
  };
}

/** The route with meta/brief/diff cached and the session left to the wire. */
async function renderRoute() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, retryDelay: 1 } },
  });
  queryClient.setQueryData(
    buildPrMetaQueryOptions(REPO_ID, PR_NUMBER).queryKey,
    meta(),
  );
  queryClient.setQueryData(
    buildDbBriefQueryOptions(REPO_ID, PR_NUMBER, SPAN.base, SPAN.head).queryKey,
    briefFixture,
  );
  queryClient.setQueryData(
    buildPrDiffQueryOptions(REPO_ID, PR_NUMBER, SPAN.base, SPAN.head).queryKey,
    "",
  );
  // Cache the other supporting reads so only the session consumes the
  // scripted response, regardless of which prefetch starts first.
  queryClient.setQueryData(
    buildDbBriefContextQueryOptions(REPO_ID, PR_NUMBER, SPAN.base, SPAN.head)
      .queryKey,
    null,
  );
  queryClient.setQueryData(
    buildDbBriefLayoutQueryOptions(REPO_ID, PR_NUMBER, SPAN.base, SPAN.head)
      .queryKey,
    {},
  );
  queryClient.setQueryData(buildVersionQueryOptions().queryKey, {
    kind: VersionStates.UNKNOWN,
  });
  // The loader reads the viewer too, to know whether the failing-key band's
  // read starts; cached for the same reason.
  const viewer: ViewerState = {
    kind: ViewerStates.SIGNED_IN,
    id: "42",
    login: "octocat",
    avatarUrl: "https://avatars.example/octocat.png",
    operator: false,
  };
  queryClient.setQueryData(buildViewerQueryOptions().queryKey, viewer);
  const router = createRouter({
    routeTree,
    context: { queryClient },
    history: createMemoryHistory({
      initialEntries: [
        `/repos/${REPO_ID}/pulls/${String(PR_NUMBER)}?base=${SPAN.base}&head=${SPAN.head}`,
      ],
    }),
  });
  await router.load();
  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return queryClient;
}

function viewedCheckboxes(): HTMLInputElement[] {
  return screen.getAllByRole<HTMLInputElement>("checkbox", { name: /viewed/i });
}

describe("the session read in the route loader", () => {
  it.each([200, 404])(
    "does not repeat a settled explanation prefetch returning %i",
    async (status) => {
      const prefix = `/api/repos/${REPO_ID}/pulls/${PR_NUMBER}/explanation`;
      const pending = holdRead();
      const seen = vi.fn();
      fetchMock.mockImplementation(async (input) => {
        if (typeof input === "string" && input.startsWith(prefix)) {
          seen();
          return Response.json(
            { state: "disabled", enabled: false, canRequest: false },
            { status },
          );
        }
        return pending.reply;
      });
      const rendering = renderRoute();
      await waitFor(() => expect(seen).toHaveBeenCalledOnce());
      pending.answer(Response.json(workedSession()));
      const client = await rendering;
      await waitFor(() => expect(client.isFetching()).toBe(0));
      expect(seen).toHaveBeenCalledOnce();
    },
  );

  it("keeps private marks when the optional explanation read fails", async () => {
    const pending = holdRead();
    const prefix = `/api/repos/${REPO_ID}/pulls/${PR_NUMBER}/explanation`;
    fetchMock.mockImplementation(async (input) =>
      typeof input === "string" && input.startsWith(prefix)
        ? pending.reply
        : Response.json(workedSession()),
    );
    const client = await renderRoute();
    expect(viewedCheckboxes()[0]?.checked).toBe(true);
    const reads = fetchMock.mock.calls.filter(
      ([input]) => typeof input === "string" && input.startsWith(prefix),
    );
    expect(reads.map(([input]) => input)).toEqual([
      `${prefix}?base=${SPAN.base}&head=${SPAN.head}`,
    ]);
    await act(async () => {
      pending.answer(new Response(null, { status: 404 }));
    });
    await waitFor(() => expect(client.isFetching()).toBe(0));
    expect(screen.getByText("the draft I already wrote")).toBeTruthy();
    expect(viewedCheckboxes()[0]?.disabled).toBe(false);
  });

  it("first paint already carries the session, with no unmarked flash", async () => {
    fetchMock.mockResolvedValue(
      new Response(JSON.stringify(workedSession()), { status: 200 }),
    );
    await renderRoute();
    // Asserted with NO waiting: the loader resolved the read, so the very
    // first render shows the mark and the draft.
    expect(viewedCheckboxes()[0]?.checked).toBe(true);
    expect(screen.getByText("the draft I already wrote")).toBeTruthy();
  });

  it("hides saved drafts and marks while another account's read fails", async () => {
    fetchMock.mockImplementation(async () => Response.json(workedSession()));
    const client = await renderRoute();
    const draft = "the draft I already wrote";
    expect(screen.getByText(draft)).toBeTruthy();
    const pending = holdRead();
    fetchMock.mockImplementation(() => pending.reply);
    const next: ViewerState = {
      kind: ViewerStates.SIGNED_IN,
      id: "84",
      avatarUrl: "",
      operator: false,
    };
    await act(async () => {
      client.setQueryData(buildViewerQueryOptions().queryKey, next);
    });
    await waitFor(() => expect(screen.queryByText(draft)).toBeNull());
    expect(viewedCheckboxes()[0]?.checked).toBe(false);
    expect(viewedCheckboxes()[0]?.disabled).toBe(true);
    await act(async () => {
      pending.answer(new Response(null, { status: 500 }));
    });
    await waitFor(() => expect(client.isFetching()).toBe(0));
    expect(screen.queryByText(draft)).toBeNull();
    expect(viewedCheckboxes()[0]?.disabled).toBe(true);
  });

  it("degrades: a failed read renders the Brief with writes off", async () => {
    fetchMock.mockResolvedValue(new Response("nope", { status: 500 }));
    await renderRoute();
    // The Brief is on screen…
    expect(
      screen.getAllByRole("heading", { level: 1, name: briefFixture.pr.title }),
    ).toBeTruthy();
    expect(viewedCheckboxes().length).toBeGreaterThan(0);
    // …and every write is off, not just the composer: a read mark or a
    // dismissal made blind is still a write against work the reviewer cannot
    // see. The Viewed toggles disable with the rest.
    expect(viewedCheckboxes().every((box) => box.disabled)).toBe(true);
    // And it SAYS so: a screen that silently refuses is worse than one that
    // explains. The chip rides the same posture as the controls.
    expect(screen.getAllByText("Read-only").length).toBeGreaterThan(0);
    // The review flow states the reason instead of opening.
    fireEvent.click(await screen.findByRole("button", { name: /^submit$/i }));
    const advisory = screen.queryByRole("button", { name: /^continue$/i });
    if (advisory !== null) {
      fireEvent.click(advisory);
    }
    expect(
      (await screen.findAllByText(/review session couldn't be loaded/i)).length,
    ).toBeGreaterThan(0);
  });
});

describe("per-action writes through the route", () => {
  it("fires exactly ONE operation when a chunk is marked viewed", async () => {
    fetchMock.mockResolvedValue(
      new Response(JSON.stringify(emptySessionPayload()), { status: 200 }),
    );
    await renderRoute();
    const before = fetchMock.mock.calls.length;
    fireEvent.click(viewedCheckboxes()[0] as HTMLInputElement);
    await waitFor(() =>
      expect(fetchMock.mock.calls.length).toBeGreaterThan(before),
    );
    const writes = fetchMock.mock.calls
      .slice(before)
      .filter(([, init]) => init?.method !== undefined);
    expect(writes).toHaveLength(1);
    expect(writes[0]?.[0]).toBe(
      `/api/repos/${REPO_ID}/pulls/${String(PR_NUMBER)}/session/chunks/chunk-a/read?base=${SPAN.base}&head=${SPAN.head}`,
    );
    expect(writes[0]?.[1]?.method).toBe("POST");
    expect(writes[0]?.[1]?.body).toBeUndefined();
    expect(
      new Headers(writes[0]?.[1]?.headers).get(EXPECTED_VIEWER_HEADER),
    ).toBe("42");
  });

  it("a frozen 409 closes the SCREEN, not just the one action", async () => {
    fetchMock.mockImplementation((input) => {
      const path = input instanceof Request ? input.url : input.toString();
      if (path.includes("/session/")) {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              error: "conflict",
              code: "pr-changed-since-read",
            }),
            { status: 409 },
          ),
        );
      }
      return Promise.resolve(
        new Response(JSON.stringify(emptySessionPayload()), { status: 200 }),
      );
    });
    await renderRoute();
    expect(viewedCheckboxes().every((box) => box.disabled)).toBe(false);
    fireEvent.click(viewedCheckboxes()[0] as HTMLInputElement);
    // The mark reverts AND every other control goes read-only with it.
    await waitFor(() =>
      expect(viewedCheckboxes().every((box) => box.disabled)).toBe(true),
    );
    expect(viewedCheckboxes()[0]?.checked).toBe(false);
    // …and it SAYS why through the page live region, a control that
    // disables without explanation is worse than one that refuses loudly.
    expect(
      (await screen.findAllByText(/superseded and read-only/i)).length,
    ).toBeGreaterThan(0);
  });

  it("refetches on window focus and replaces the store with what came back", async () => {
    fetchMock.mockImplementation(() =>
      Promise.resolve(
        new Response(JSON.stringify(emptySessionPayload()), { status: 200 }),
      ),
    );
    const qc = await renderRoute();
    // The loader's read (and the router's mount re-run of it) must settle
    // first: react-query dedupes a focus refetch into a request in flight.
    await waitFor(() => expect(qc.isFetching()).toBe(0));
    expect(viewedCheckboxes()[0]?.checked).toBe(false);
    // A CLI write landed while the tab was in the background. A fresh
    // Response per call: a Response body reads exactly once.
    fetchMock.mockImplementation(() =>
      Promise.resolve(
        new Response(JSON.stringify(workedSession()), { status: 200 }),
      ),
    );
    const before = fetchMock.mock.calls.length;
    act(() => {
      focusManager.setFocused(false);
      focusManager.setFocused(true);
    });
    await waitFor(() =>
      expect(fetchMock.mock.calls.length).toBeGreaterThan(before),
    );
    await waitFor(() => expect(viewedCheckboxes()[0]?.checked).toBe(true));
    expect(screen.getByText("the draft I already wrote")).toBeTruthy();
    focusManager.setFocused(undefined);
  });
});
