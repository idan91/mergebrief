// @vitest-environment jsdom
// The loader runs as the browser runs it on a client navigation. The page's
// component never mounts, so a diff read seen here is the loader's own.
import { QueryClient } from "@tanstack/react-query";
import { afterEach, describe, expect, it, vi } from "vitest";

import type * as ApiFetchModule from "../data/apiFetch";

vi.mock("../data/apiFetch", async (importOriginal) => {
  const actual = await importOriginal<typeof ApiFetchModule>();
  return { ...actual, apiFetch: vi.fn() };
});

import { apiFetch } from "../data/apiFetch";
import { buildPrMetaQueryOptions } from "../features/pulls/queries";
import type { PrSummary } from "../features/pulls/types";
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
  meta: PrSummary;
  /** The span a link names; absent on a bare pull request address. */
  linked?: { base: string; head: string };
  /** The router's hover preload, not a navigation. */
  preload: boolean;
}

async function runLoader({ meta, linked, preload }: LoaderRun): Promise<void> {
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
