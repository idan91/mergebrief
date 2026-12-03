// @vitest-environment jsdom
// Keep route tests in the owning feature to avoid file-based route generation.
import { QueryClientProvider, type QueryClient } from "@tanstack/react-query";
import {
  createMemoryHistory,
  createRouter,
  RouterProvider,
} from "@tanstack/react-router";
import { act, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { briefFixture } from "@web/features/brief/test-utils";
import { routeTree } from "../../routeTree.gen";
import { emptySessionPayload } from "../review/session";
import { buildVersionQueryOptions } from "../version/queries";
import { VersionStates } from "../version/types";
import { buildPrDiffQueryOptions, buildPrMetaQueryOptions } from "./queries";
import { stubQueryClient } from "./test-utils";
import type { PrSummary } from "./types";

const REPO_ID = "424242";
const PR_NUMBER = 7;
const SPAN = { base: "base-1", head: "head-1" };
const PULL_PATH = `/api/repos/${REPO_ID}/pulls/${String(PR_NUMBER)}`;
const WAIT_HEADING = /generating the brief/i;

function stubMeta(overrides: Partial<PrSummary>): PrSummary {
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
    ...overrides,
  };
}

const GENERATING_META = stubMeta({
  briefAvailable: false,
  generation: {
    status: "running",
    phase: "generating",
    attempts: 0,
    updatedAt: "2026-07-06T12:00:00.000Z",
  },
});

/** One read the test answers when it chooses to. */
interface HeldRead {
  reply: Promise<Response>;
  answer: (response: Response) => void;
}

function holdRead(): HeldRead {
  let answer: (response: Response) => void = () => undefined;
  const reply = new Promise<Response>((resolve) => {
    answer = resolve;
  });
  return { reply, answer };
}

function replyBrief(): Response {
  return new Response(JSON.stringify(briefFixture), { status: 200 });
}

function replySession(): Response {
  return new Response(JSON.stringify(emptySessionPayload()), { status: 200 });
}

function replyFailure(): Response {
  return Response.json(
    { error: "internal", code: "internal-error" },
    { status: 500 },
  );
}

interface HandOffReads {
  brief: HeldRead;
  session: HeldRead;
}

function readPathname(input: RequestInfo | URL): string {
  const href = input instanceof Request ? input.url : String(input);
  return new URL(href, "http://localhost").pathname;
}

/** A wait page on screen, with the Brief's two gating reads left to the test. */
async function renderWaitPage(): Promise<{
  queryClient: QueryClient;
  reads: HandOffReads;
}> {
  const reads: HandOffReads = { brief: holdRead(), session: holdRead() };
  vi.stubGlobal(
    "fetch",
    vi.fn((input: RequestInfo | URL) => {
      const pathname = readPathname(input);
      // Each read gets its own body: the Brief reads its session again on mount.
      if (pathname === `${PULL_PATH}/brief`) {
        return reads.brief.reply.then((response) => response.clone());
      }
      if (pathname === `${PULL_PATH}/session`) {
        return reads.session.reply.then((response) => response.clone());
      }
      return Promise.resolve(new Response("{}", { status: 200 }));
    }),
  );
  const queryClient = stubQueryClient();
  queryClient.setQueryData(
    buildPrMetaQueryOptions(REPO_ID, PR_NUMBER).queryKey,
    GENERATING_META,
  );
  queryClient.setQueryData(
    buildPrDiffQueryOptions(REPO_ID, PR_NUMBER, SPAN.base, SPAN.head).queryKey,
    "",
  );
  queryClient.setQueryData(buildVersionQueryOptions().queryKey, {
    kind: VersionStates.UNKNOWN,
  });
  const router = createRouter({
    routeTree,
    context: { queryClient },
    history: createMemoryHistory({
      initialEntries: [`/repos/${REPO_ID}/pulls/${String(PR_NUMBER)}`],
    }),
  });
  await router.load();
  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  await screen.findByRole("heading", { name: WAIT_HEADING });
  return { queryClient, reads };
}

function countReadsOf(pathname: string): number {
  return vi
    .mocked(fetch)
    .mock.calls.filter(([input]) => readPathname(input) === pathname).length;
}

/** The meta poll's answer once the generation has finished, and the brief read it starts. */
async function reportBriefReady(queryClient: QueryClient): Promise<void> {
  await act(async () => {
    queryClient.setQueryData(
      buildPrMetaQueryOptions(REPO_ID, PR_NUMBER).queryKey,
      stubMeta({}),
    );
    await vi.waitFor(() => {
      expect(countReadsOf(`${PULL_PATH}/brief`)).toBeGreaterThan(0);
    });
  });
}

async function answerRead(read: HeldRead, response: Response): Promise<void> {
  await act(async () => {
    read.answer(response);
    await read.reply;
    // The read's parse and the cache write settle on later turns.
    await new Promise((resolve) => {
      setTimeout(resolve, 0);
    });
  });
}

function queryWaitHeading(): HTMLElement | null {
  return screen.queryByRole("heading", { name: WAIT_HEADING });
}

function queryBriefHeadings(): HTMLElement[] {
  return screen.queryAllByRole("heading", {
    level: 1,
    name: briefFixture.pr.title,
  });
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("a wait page whose brief finishes", () => {
  it("stays on screen while the brief is still being read", async () => {
    const { queryClient } = await renderWaitPage();

    await reportBriefReady(queryClient);

    expect(queryWaitHeading()).not.toBeNull();
    expect(queryBriefHeadings()).toHaveLength(0);
  });

  it("stays on screen until the review session is read too", async () => {
    const { queryClient, reads } = await renderWaitPage();
    await reportBriefReady(queryClient);

    await answerRead(reads.brief, replyBrief());

    expect(queryWaitHeading()).not.toBeNull();
    expect(queryBriefHeadings()).toHaveLength(0);
  });

  it("gives way to the Brief once its reads have landed", async () => {
    const { queryClient, reads } = await renderWaitPage();
    await reportBriefReady(queryClient);

    await answerRead(reads.brief, replyBrief());
    await answerRead(reads.session, replySession());

    expect(queryBriefHeadings().length).toBeGreaterThan(0);
    expect(queryWaitHeading()).toBeNull();
  });

  it("gives way to the Brief when the session read fails", async () => {
    const { queryClient, reads } = await renderWaitPage();
    await reportBriefReady(queryClient);

    await answerRead(reads.brief, replyBrief());
    await answerRead(reads.session, replyFailure());

    expect(queryBriefHeadings().length).toBeGreaterThan(0);
    expect(queryWaitHeading()).toBeNull();
  });

  it("moves focus the wait page held onto the Brief", async () => {
    const { queryClient, reads } = await renderWaitPage();
    screen.getByRole("main").focus();
    await reportBriefReady(queryClient);

    await answerRead(reads.brief, replyBrief());
    await answerRead(reads.session, replySession());

    expect(queryBriefHeadings().length).toBeGreaterThan(0);
    expect(document.activeElement).toBe(screen.getByRole("main"));
  });

  it("gives way to the failure when the brief read fails", async () => {
    const { queryClient, reads } = await renderWaitPage();
    await reportBriefReady(queryClient);

    await answerRead(reads.session, replySession());
    await answerRead(reads.brief, replyFailure());

    await screen.findByRole("heading", { name: "Brief failed to load" });
    expect(queryWaitHeading()).toBeNull();
  });
});
