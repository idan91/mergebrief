// @vitest-environment jsdom
import { QueryClient, QueryObserver } from "@tanstack/react-query";
import { afterEach, describe, expect, it, vi } from "vitest";

import type * as ApiFetchModule from "../../../data/apiFetch";

vi.mock("../../../data/apiFetch", async (importOriginal) => {
  const actual = await importOriginal<typeof ApiFetchModule>();
  return { ...actual, apiFetch: vi.fn() };
});

import { apiFetch } from "../../../data/apiFetch";
import { briefFixture, makeChunk } from "@web/features/brief/test-utils";
import type { Brief } from "@web/features/brief/model";
import { buildPrDiffQueryOptions } from "../queries";
import {
  prefetchSpanDiff,
  readDiffPreloadPath,
  setWantedPull,
} from "./diff-prefetch";

const PULL = { repoId: "424242", prNumber: 7 };
const OTHER_PULL = { repoId: "424242", prNumber: 8 };
const SPAN = { base: "a".repeat(40), head: "b".repeat(40) };
const DIFF_PATH = `/api/repos/424242/pulls/7/diff?base=${SPAN.base}&head=${SPAN.head}`;

function stubBriefOfFiles(count: number): Brief {
  const chunks = Array.from({ length: count }, (_, index) => ({
    ...makeChunk(),
    id: `c${String(index)}`,
    file: `src/file-${String(index)}.ts`,
  }));
  return { ...briefFixture, chunks };
}

/** A hover as the route runs it: the wanted pull request first, then the loader's reads. */
async function startHover(
  brief: Brief,
  queryClient = new QueryClient(),
): Promise<void> {
  setWantedPull(PULL, true);
  prefetchSpanDiff(queryClient, {
    ...PULL,
    span: SPAN,
    preload: true,
    brief: Promise.resolve(brief),
  });
  await settle();
}

function buildDiffOptions() {
  return buildPrDiffQueryOptions(
    PULL.repoId,
    PULL.prNumber,
    SPAN.base,
    SPAN.head,
  );
}

/** Holds every diff read open and returns the signal the first one was given. */
async function readHeldSignal(
  queryClient: QueryClient,
): Promise<AbortSignal | undefined> {
  vi.mocked(apiFetch).mockReturnValue(new Promise(() => undefined));
  await startHover(stubBriefOfFiles(1), queryClient);
  return vi.mocked(apiFetch).mock.calls[0]?.[1]?.signal;
}

async function settle(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 0));
}

function listDiffReads(): unknown[] {
  return vi.mocked(apiFetch).mock.calls.filter(([path]) => path === DIFF_PATH);
}

afterEach(() => {
  vi.mocked(apiFetch).mockReset();
  // The wanted pull request outlives a test.
  setWantedPull(OTHER_PULL, true);
});

describe("the span diff prefetch in the browser", () => {
  it("starts the read at once on a navigation, before the brief lands", () => {
    vi.mocked(apiFetch).mockResolvedValue(new Response("diff"));
    prefetchSpanDiff(new QueryClient(), {
      repoId: "424242",
      prNumber: 7,
      span: SPAN,
      preload: false,
      brief: new Promise<Brief>(() => undefined),
    });

    expect(listDiffReads()).toHaveLength(1);
  });

  it("starts the read on a hover over a diff of 300 files", async () => {
    vi.mocked(apiFetch).mockResolvedValue(new Response("diff"));
    await startHover(stubBriefOfFiles(300));

    expect(listDiffReads()).toHaveLength(1);
  });

  it("never starts the read on a hover over a diff past 300 files", async () => {
    await startHover(stubBriefOfFiles(301));

    expect(listDiffReads()).toHaveLength(0);
  });

  it("starts the read on a navigation to a pull request with no brief yet", () => {
    vi.mocked(apiFetch).mockResolvedValue(new Response("diff"));
    prefetchSpanDiff(new QueryClient(), {
      repoId: "424242",
      prNumber: 7,
      span: SPAN,
      preload: false,
    });

    expect(listDiffReads()).toHaveLength(1);
  });

  it("never starts the read on a hover with no brief to size the diff", async () => {
    prefetchSpanDiff(new QueryClient(), {
      repoId: "424242",
      prNumber: 7,
      span: SPAN,
      preload: true,
    });
    await settle();

    expect(listDiffReads()).toHaveLength(0);
  });

  it("puts the query back as it was when another hover ends the read", async () => {
    const queryClient = new QueryClient();
    const signal = await readHeldSignal(queryClient);

    setWantedPull(OTHER_PULL, true);

    const { queryKey } = buildDiffOptions();
    const state = queryClient.getQueryState(queryKey);
    expect(signal?.aborted).toBe(true);
    expect(state).toMatchObject({ status: "pending", fetchStatus: "idle" });
  });

  it("never ends a read a mounted reader waits on", async () => {
    const queryClient = new QueryClient();
    const signal = await readHeldSignal(queryClient);
    const observer = new QueryObserver(queryClient, buildDiffOptions());
    const unsubscribe = observer.subscribe(() => undefined);

    setWantedPull(OTHER_PULL, true);
    unsubscribe();

    expect(signal?.aborted).toBe(false);
    expect(apiFetch).toHaveBeenCalledTimes(1);
  });

  it("never ends a read the page started before the hover", async () => {
    vi.mocked(apiFetch).mockReturnValue(new Promise(() => undefined));
    const queryClient = new QueryClient();
    prefetchSpanDiff(queryClient, { ...PULL, span: SPAN, preload: false });
    await startHover(stubBriefOfFiles(1), queryClient);

    setWantedPull(OTHER_PULL, true);

    const { queryKey } = buildDiffOptions();
    expect(queryClient.getQueryState(queryKey)?.fetchStatus).toBe("fetching");
    expect(apiFetch).toHaveBeenCalledTimes(1);
  });

  it("leaves the preload link to the server render", () => {
    expect(readDiffPreloadPath("424242", 7, SPAN)).toBeUndefined();
  });
});
