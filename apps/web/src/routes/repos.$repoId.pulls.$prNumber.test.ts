// @vitest-environment jsdom
// The loader runs as the browser runs it on a client navigation. The page's
// component never mounts, so a diff read seen here is the loader's own.
import { QueryClient } from "@tanstack/react-query";
import { QUICK_ANSWER_HEADER } from "contract";
import { afterEach, describe, expect, it, vi } from "vitest";

import type * as ApiFetchModule from "../data/apiFetch";

vi.mock("../data/apiFetch", async (importOriginal) => {
  const actual = await importOriginal<typeof ApiFetchModule>();
  return { ...actual, apiFetch: vi.fn() };
});

import { apiFetch } from "../data/apiFetch";
import { buildViewerQueryOptions } from "../features/account/queries";
import { ViewerStates, type ViewerState } from "../features/account/types";
import { buildPrMetaQueryOptions } from "../features/pulls/queries";
import type { PrSummary } from "../features/pulls/types";
import { buildConnectionsQueryOptions } from "../features/settings/queries";
import { buildVersionQueryOptions } from "../features/version/queries";
import { VersionStates } from "../features/version/types";
import { Route } from "./repos.$repoId.pulls.$prNumber";

const REPO_ID = "424242";
const PR_NUMBER = 7;
const BASE = "a".repeat(40);
const HEAD = "b".repeat(40);
/** The base a generating link carried before the pull request's base moved. */
const LINKED_BASE = "c".repeat(40);
const DIFF_PATH = `/api/repos/${REPO_ID}/pulls/${String(PR_NUMBER)}/diff?base=${BASE}&head=${HEAD}`;

/** A running first brief before the pull request's span is known. */
const SPANLESS_PR: PrSummary = {
  repoId: REPO_ID,
  repoSlug: "octo/hello",
  prNumber: PR_NUMBER,
  title: "Fix the parser",
  state: "open",
  headSha: HEAD,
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

/** The same wait over a known span: the wait page reads that span's diff. */
const GENERATING_PR: PrSummary = { ...SPANLESS_PR, baseSha: BASE };

interface LoaderRun {
  /** The cached pull request; absent when the loader has to ask for it. */
  meta?: PrSummary;
  /** The span a link names; absent on a bare pull request address. */
  linked?: { base: string; head: string };
  /** The router's hover preload, not a navigation. */
  preload: boolean;
  /** Whether the cached viewer is an Operator; no by default. */
  operator?: boolean;
}

async function runLoader({
  meta,
  linked,
  preload,
  operator = false,
}: LoaderRun): Promise<QueryClient> {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  if (meta !== undefined) {
    queryClient.setQueryData(
      buildPrMetaQueryOptions(REPO_ID, PR_NUMBER).queryKey,
      meta,
    );
  }
  queryClient.setQueryData(buildVersionQueryOptions().queryKey, {
    kind: VersionStates.UNKNOWN,
  });
  const viewer: ViewerState = {
    kind: ViewerStates.SIGNED_IN,
    login: "octocat",
    id: "42",
    avatarUrl: "https://avatars.example/octocat.png",
    operator,
  };
  queryClient.setQueryData(buildViewerQueryOptions().queryKey, viewer);
  const loader = Route.options.loader;
  if (typeof loader !== "function") {
    throw new Error("the pull request route declares no loader");
  }

  await loader({
    context: { queryClient },
    params: { repoId: REPO_ID, prNumber: String(PR_NUMBER) },
    deps: linked ?? {},
    location: { href: `/repos/${REPO_ID}/pulls/${String(PR_NUMBER)}` },
    preload,
  } as never);
  return queryClient;
}

/** Every diff answers; any other read finds nothing, as a brief not yet stored does. */
function answerDiffsOnly(): void {
  vi.mocked(apiFetch).mockImplementation(async (path) => {
    if (path.includes("/diff?")) {
      return new Response("diff");
    }
    const refusal = JSON.stringify({ error: "refused", code: "not_found" });
    return new Response(refusal, { status: 404 });
  });
}

const CONNECTIONS_PATH = "/api/instance-settings/connections";
const FAILING_KEY = {
  connections: [
    {
      id: "anthropic-failing",
      type: "anthropic",
      host: "api.anthropic.com",
      state: "failing",
      lastFour: "4f2a",
      setAt: "2026-12-10T09:00:00.000Z",
    },
  ],
};

/** The Connections read answers; any other read finds nothing. */
function answerConnectionsOnly(): void {
  vi.mocked(apiFetch).mockImplementation(async (path) => {
    if (path === CONNECTIONS_PATH) {
      return Response.json(FAILING_KEY);
    }
    const refusal = JSON.stringify({ error: "refused", code: "not_found" });
    return new Response(refusal, { status: 404 });
  });
}

function listConnectionReads(): unknown[] {
  return vi
    .mocked(apiFetch)
    .mock.calls.filter(([path]) => path === CONNECTIONS_PATH);
}

function listDiffReads(): unknown[] {
  return vi.mocked(apiFetch).mock.calls.filter(([path]) => path === DIFF_PATH);
}

afterEach(() => {
  vi.mocked(apiFetch).mockReset();
});

describe("pull request route loader on a waiting page", () => {
  it("starts the wait page's diff read on a navigation", async () => {
    vi.mocked(apiFetch).mockResolvedValue(new Response("diff"));

    await runLoader({ meta: GENERATING_PR, preload: false });

    expect(listDiffReads()).toHaveLength(1);
  });

  it("reads the diff on the page's own span under a link to an older base", async () => {
    answerDiffsOnly();

    await runLoader({
      meta: GENERATING_PR,
      linked: { base: LINKED_BASE, head: HEAD },
      preload: false,
    });

    expect(listDiffReads()).toHaveLength(1);
  });

  it("starts no diff read on a hover over the link", async () => {
    vi.mocked(apiFetch).mockResolvedValue(new Response("diff"));

    await runLoader({ meta: GENERATING_PR, preload: true });

    expect(listDiffReads()).toHaveLength(0);
  });

  it("starts no diff read while the span is unknown", async () => {
    vi.mocked(apiFetch).mockResolvedValue(new Response("diff"));

    await runLoader({ meta: SPANLESS_PR, preload: false });

    expect(vi.mocked(apiFetch)).not.toHaveBeenCalled();
  });
});

describe("pull request route loader while GitHub is down", () => {
  const META_PATH = `/api/repos/${REPO_ID}/pulls/${String(PR_NUMBER)}`;
  const linked = { base: BASE, head: HEAD };

  it("fails with the pull request, not with the reads that still wait", async () => {
    vi.mocked(apiFetch).mockImplementation((path) =>
      path === META_PATH
        ? Promise.resolve(
            Response.json(
              { error: "refused", code: "github-unavailable" },
              { status: 502 },
            ),
          )
        : new Promise(() => {}),
    );

    await expect(runLoader({ linked, preload: false })).rejects.toMatchObject({
      code: "github-unavailable",
    });
  });

  it("asks for an early answer on the pull request alone", async () => {
    answerDiffsOnly();

    await runLoader({ linked, preload: false }).catch(() => undefined);

    const quickPaths = vi
      .mocked(apiFetch)
      .mock.calls.filter(([, init]) => init?.headers?.[QUICK_ANSWER_HEADER])
      .map(([path]) => path);
    expect(quickPaths).toEqual([META_PATH]);
  });
});

describe("pull request route loader and the failing-key band", () => {
  it("reads an Operator's Connections before the page renders", async () => {
    answerConnectionsOnly();

    const queryClient = await runLoader({
      meta: GENERATING_PR,
      preload: false,
      operator: true,
    });

    const cached = queryClient.getQueryData(
      buildConnectionsQueryOptions().queryKey,
    );
    expect(cached).toEqual(FAILING_KEY);
    expect(listConnectionReads()).toHaveLength(1);
  });

  it("reads no Connections for a viewer who is no Operator", async () => {
    answerConnectionsOnly();

    await runLoader({ meta: GENERATING_PR, preload: false });

    expect(listConnectionReads()).toHaveLength(0);
  });
});

/** The preload links the page's head sends for a loaded pull request. */
async function listHeadPreloads(diffPreloadPath?: string) {
  const head = Route.options.head;
  if (head === undefined) {
    throw new Error("the pull request route declares no head");
  }
  const loaderData = {
    title: SPANLESS_PR.title,
    prNumber: PR_NUMBER,
    repoSlug: SPANLESS_PR.repoSlug,
    diffPreloadPath,
  };
  const resolved = await head({
    loaderData,
    match: {
      error: undefined,
      updatedAt: Date.now(),
      context: { queryClient: new QueryClient() },
    },
  } as never);
  const links = resolved.links ?? [];
  return links.filter((link) => link?.rel === "preload");
}

describe("pull request route head", () => {
  it("preloads the title and code fonts on a page with no diff to preload", async () => {
    const preloads = await listHeadPreloads();

    expect(preloads.map((link) => [link?.as, link?.href])).toEqual([
      ["font", expect.stringMatching(/ibm-plex-sans-latin-600-normal\.woff2$/)],
      ["font", expect.stringMatching(/ibm-plex-mono-latin-400-normal\.woff2$/)],
    ]);
  });

  it("preloads the diff ahead of the fonts when the page has one", async () => {
    const preloads = await listHeadPreloads(DIFF_PATH);

    expect(preloads.map((link) => [link?.as, link?.href])).toEqual([
      ["fetch", DIFF_PATH],
      ["font", expect.stringMatching(/ibm-plex-sans-latin-600-normal\.woff2$/)],
      ["font", expect.stringMatching(/ibm-plex-mono-latin-400-normal\.woff2$/)],
    ]);
  });
});
