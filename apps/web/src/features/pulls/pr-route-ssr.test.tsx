// No jsdom: this renders the route the way the server does, to a string.
// The real root and the PR route's real loader and head run; only the PR
// page's component is a stub, so the Brief UI graph never loads.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  createMemoryHistory,
  createRootRouteWithContext,
  createRoute,
  createRouter,
  RouterProvider,
} from "@tanstack/react-router";
import { renderToString } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";

import type * as ApiFetchModule from "../../data/apiFetch";

vi.mock("../../data/apiFetch", async (importOriginal) => {
  const actual = await importOriginal<typeof ApiFetchModule>();
  return { ...actual, apiFetch: vi.fn() };
});

import { apiFetch } from "../../data/apiFetch";

import { buildVersionQueryOptions } from "@web/features/version/queries";
import { VersionStates } from "@web/features/version/types";
import type { RouterContext } from "../../router";
import { Route as appRootRoute } from "../../routes/__root";
import { Route as appPrRoute } from "../../routes/repos.$repoId.pulls.$prNumber";
import { buildPrMetaQueryOptions } from "./queries";
import type { PrSummary } from "./types";

const REPO_ID = "424242";
const PR_NUMBER = 7;
const HOSTILE_TITLE = "</title><script>alert(1)</script>";
const PR_PATH = `/repos/${REPO_ID}/pulls/${String(PR_NUMBER)}`;
const BASE = "a".repeat(40);
const HEAD = "b".repeat(40);
/** The base the generating link carried before the PR's base moved. */
const LINKED_BASE = "c".repeat(40);
/** A read the document asks the browser to start; a font preload is not one. */
const FETCH_PRELOAD_LINK = /<link[^>]*rel="preload"[^>]*as="fetch"[^>]*>/g;

const waitingPr: PrSummary = {
  repoId: REPO_ID,
  repoSlug: "octo/hello",
  prNumber: PR_NUMBER,
  title: HOSTILE_TITLE,
  state: "open",
  headSha: "head-1",
  briefAvailable: false,
  draft: false,
  viewerIsAuthor: false,
  viewerCanResolve: false,
  viewerCanPush: false,
  generateEveryPush: false,
  appInstalled: true,
  behind: false,
  generation: {
    status: "pending",
    attempts: 0,
    updatedAt: "2026-07-06T12:00:00.000Z",
  },
  updatedAt: "2026-07-06T12:00:00.000Z",
};

/** The app's root, rebuilt so the real route tree stays untouched. */
const rootRoute = createRootRouteWithContext<RouterContext>()(
  appRootRoute.options as never,
);

const prRoute = createRoute({
  ...appPrRoute.options,
  getParentRoute: () => rootRoute,
  path: "/repos/$repoId/pulls/$prNumber",
  component: () => null,
} as never);

/** A running first brief over a known span: the wait page reads that span's diff. */
const generatingPr: PrSummary = {
  ...waitingPr,
  title: "Fix the parser",
  baseSha: BASE,
  headSha: HEAD,
  generation: {
    status: "running",
    attempts: 1,
    updatedAt: "2026-07-06T12:00:00.000Z",
  },
};

async function renderPrRouteToString(
  meta: PrSummary = waitingPr,
  entry: string = PR_PATH,
): Promise<string> {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  queryClient.setQueryData(
    buildPrMetaQueryOptions(REPO_ID, PR_NUMBER).queryKey,
    meta,
  );
  queryClient.setQueryData(buildVersionQueryOptions().queryKey, {
    kind: VersionStates.UNKNOWN,
  });

  const router = createRouter({
    routeTree: rootRoute.addChildren([prRoute]),
    context: { queryClient },
    history: createMemoryHistory({ initialEntries: [entry] }),
  });
  await router.load();

  return renderToString(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
}

function readPreloadHrefs(html: string): string[] {
  const links = html.match(FETCH_PRELOAD_LINK) ?? [];
  return links.map((link) => /href="([^"]*)"/.exec(link)?.[1] ?? "");
}

afterEach(() => {
  vi.mocked(apiFetch).mockReset();
});

describe("PR brief tab title on the server render", () => {
  it("escapes markup in a PR title", async () => {
    const html = await renderPrRouteToString();

    expect(html).toContain(
      "<title>&lt;/title&gt;&lt;script&gt;alert(1)&lt;/script&gt; · #7 · octo/hello · MergeBrief</title>",
    );
    expect(html).not.toContain(HOSTILE_TITLE);
  });

  it("renders one title, the route's over the root's", async () => {
    const html = await renderPrRouteToString();
    const titleCount = html.split("<title>").length - 1;

    expect(titleCount).toBe(1);
    expect(html).not.toContain("<title>MergeBrief</title>");
  });
});

describe("the diff preload link on the server render of a wait page", () => {
  it("names the diff a generating pull request's wait page reads", async () => {
    const html = await renderPrRouteToString(generatingPr);

    expect(readPreloadHrefs(html)).toEqual([
      `/api/repos/${REPO_ID}/pulls/${String(PR_NUMBER)}/diff?base=${BASE}&amp;head=${HEAD}`,
    ]);
  });

  it("names the wait page's span when the link carried an older base", async () => {
    vi.mocked(apiFetch).mockResolvedValue(
      Response.json({ error: "Not found", code: "not-found" }, { status: 404 }),
    );

    const html = await renderPrRouteToString(
      generatingPr,
      `${PR_PATH}?base=${LINKED_BASE}&head=${HEAD}`,
    );

    expect(readPreloadHrefs(html)).toEqual([
      `/api/repos/${REPO_ID}/pulls/${String(PR_NUMBER)}/diff?base=${BASE}&amp;head=${HEAD}`,
    ]);
  });

  it("asks for no diff while the span is unknown", async () => {
    const html = await renderPrRouteToString();

    expect(readPreloadHrefs(html)).toEqual([]);
  });
});
