// @vitest-environment jsdom
import { QueryClient } from "@tanstack/react-query";
import { afterEach, describe, expect, it, vi } from "vitest";

import type * as ApiFetchModule from "../../../data/apiFetch";

vi.mock("../../../data/apiFetch", async (importOriginal) => {
  const actual = await importOriginal<typeof ApiFetchModule>();
  return { ...actual, apiFetch: vi.fn() };
});

vi.mock("./prime-highlighter", () => ({ primeBriefHighlighter: vi.fn() }));

import { apiFetch } from "../../../data/apiFetch";
import { briefFixture, makeChunk } from "@web/features/brief/test-utils";
import type { Brief } from "@web/features/brief/model";
import { prefetchSpanDiff, readDiffPreloadPath } from "./diff-prefetch";
import { primeBriefHighlighter } from "./prime-highlighter";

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

function startPrefetch(preload: boolean, brief: Brief): void {
  prefetchSpanDiff(new QueryClient(), {
    repoId: "424242",
    prNumber: 7,
    span: SPAN,
    preload,
    brief: Promise.resolve(brief),
  });
}

async function settle(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 0));
}

function listDiffReads(): unknown[] {
  return vi.mocked(apiFetch).mock.calls.filter(([path]) => path === DIFF_PATH);
}

afterEach(() => {
  vi.mocked(apiFetch).mockReset();
  vi.mocked(primeBriefHighlighter).mockReset();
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
    startPrefetch(true, stubBriefOfFiles(300));
    await settle();

    expect(listDiffReads()).toHaveLength(1);
  });

  it("never starts the read on a hover over a diff past 300 files", async () => {
    startPrefetch(true, stubBriefOfFiles(301));
    await settle();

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

  it("leaves the preload link to the server render", () => {
    expect(readDiffPreloadPath("424242", 7, SPAN)).toBeUndefined();
  });
});

describe("priming the highlighter for a hovered brief", () => {
  it("starts once the hovered diff has landed", async () => {
    let answerDiff: (diff: Response) => void = () => undefined;
    vi.mocked(apiFetch).mockReturnValue(
      new Promise((resolve) => {
        answerDiff = resolve;
      }),
    );
    const brief = stubBriefOfFiles(1);
    startPrefetch(true, brief);
    await settle();
    expect(primeBriefHighlighter).not.toHaveBeenCalled();

    answerDiff(new Response("diff"));
    await vi.waitFor(() => {
      expect(primeBriefHighlighter).toHaveBeenCalledTimes(1);
    });
    expect(primeBriefHighlighter).toHaveBeenCalledWith(brief);
  });

  it("waits for the page's own code, which shares the line", async () => {
    vi.mocked(apiFetch).mockResolvedValue(new Response("diff"));
    let finishPageCode: () => void = () => undefined;
    const pageCode = new Promise<void>((resolve) => {
      finishPageCode = resolve;
    });
    prefetchSpanDiff(new QueryClient(), {
      repoId: "424242",
      prNumber: 7,
      span: SPAN,
      preload: true,
      brief: Promise.resolve(stubBriefOfFiles(1)),
      loadPageCode: () => pageCode,
    });
    await settle();
    await settle();
    expect(primeBriefHighlighter).not.toHaveBeenCalled();

    finishPageCode();
    await vi.waitFor(() => {
      expect(primeBriefHighlighter).toHaveBeenCalledTimes(1);
    });
  });

  it("never starts for a diff that failed to load", async () => {
    vi.mocked(apiFetch).mockRejectedValue(new Error("offline"));
    startPrefetch(true, stubBriefOfFiles(1));
    await settle();

    expect(listDiffReads()).toHaveLength(1);
    expect(primeBriefHighlighter).not.toHaveBeenCalled();
  });

  it("never starts on a navigation, whose page warms its own languages", async () => {
    vi.mocked(apiFetch).mockResolvedValue(new Response("diff"));
    startPrefetch(false, stubBriefOfFiles(1));
    await settle();

    expect(listDiffReads()).toHaveLength(1);
    expect(primeBriefHighlighter).not.toHaveBeenCalled();
  });
});
