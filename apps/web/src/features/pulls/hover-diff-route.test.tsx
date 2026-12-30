// @vitest-environment jsdom
// Keep route tests in the owning feature to avoid file-based route generation.
import { QueryClientProvider } from "@tanstack/react-query";
import { createMemoryHistory, RouterProvider } from "@tanstack/react-router";
import { act, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { briefFixture } from "@web/features/brief/test-utils";
import { getRouter } from "../../router";
import { emptySessionPayload } from "../review/session";
import { buildPrMetaQueryOptions } from "./queries";
import type { PrSummary } from "./types";
import { setWantedPull } from "./utils";

const REPO_ID = "424242";
const SPAN = { base: "a".repeat(40), head: "b".repeat(40) };
const UPDATED_AT = "2026-07-06T12:00:00.000Z";
const PULL_PATH = /\/pulls\/(?<prNumber>\d+)\/(?<read>[a-z]+)$/;

function stubMeta(prNumber: number): PrSummary {
  return {
    repoId: REPO_ID,
    repoSlug: "octo/hello",
    prNumber,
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
    generation: { status: "succeeded", attempts: 0, updatedAt: UPDATED_AT },
    updatedAt: UPDATED_AT,
  };
}

interface DiffReads {
  /** The pull request of every diff request, in the order they left. */
  started: number[];
  aborted: number[];
}

/** What a read's answer waits for; one left out answers at once. */
interface HeldReads {
  brief?: Promise<void>;
  session?: Promise<void>;
}

/** Diffs never answer, so each stays in flight until something aborts it. */
function stubApi(reads: DiffReads, held: HeldReads): void {
  const answer = async (
    input: RequestInfo | URL,
    init?: RequestInit,
  ): Promise<Response> => {
    const href = input instanceof Request ? input.url : String(input);
    const { pathname } = new URL(href, "http://localhost");
    const groups = PULL_PATH.exec(pathname)?.groups;
    const prNumber = Number(groups?.["prNumber"]);

    if (groups?.["read"] === "diff") {
      reads.started.push(prNumber);
      return new Promise((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () => {
          reads.aborted.push(prNumber);
          reject(new DOMException("aborted", "AbortError"));
        });
      });
    }
    if (groups?.["read"] === "brief") {
      await held.brief;
      return Response.json(briefFixture);
    }
    if (groups?.["read"] === "session") {
      await held.session;
      return Response.json(emptySessionPayload());
    }
    return Response.json({});
  };
  vi.stubGlobal("fetch", vi.fn(answer));
}

async function settle(): Promise<void> {
  await act(async () => {
    await new Promise((resolve) => {
      setTimeout(resolve, 20);
    });
  });
}

/** A read's answer, held back until `land` runs. */
function holdRead() {
  let land: () => void = () => undefined;
  const reply = new Promise<void>((resolve) => {
    land = resolve;
  });
  return { reply, land };
}

/** The Inbox's address with every row's meta cached, as a list of links would leave it. */
async function renderApp(held: HeldReads = {}) {
  const reads: DiffReads = { started: [], aborted: [] };
  stubApi(reads, held);
  const router = getRouter();
  const { queryClient } = router.options.context;
  for (const prNumber of [1, 2, 3]) {
    const { queryKey } = buildPrMetaQueryOptions(REPO_ID, prNumber);
    queryClient.setQueryData(queryKey, stubMeta(prNumber));
  }
  router.update({
    ...router.options,
    history: createMemoryHistory({ initialEntries: ["/"] }),
  });
  await router.load();
  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );

  const buildLink = (prNumber: number) => ({
    to: "/repos/$repoId/pulls/$prNumber" as const,
    params: { repoId: REPO_ID, prNumber: String(prNumber) },
  });
  /** What a `Link` runs once the pointer or focus has rested on it. */
  const hover = async (prNumber: number): Promise<void> => {
    void router.preloadRoute(buildLink(prNumber));
    await settle();
  };
  const click = async (prNumber: number): Promise<void> => {
    void router.navigate(buildLink(prNumber));
    await settle();
  };
  const leave = async (): Promise<void> => {
    void router.navigate({ to: "/" });
    await settle();
  };
  const openSettings = async (): Promise<void> => {
    void router.navigate({ to: "/settings" });
    await settle();
  };
  const searchInbox = async (): Promise<void> => {
    void router.navigate({ to: "/", search: { q: "term" } });
    await settle();
  };
  const hoverAndClickAtOnce = async (prNumber: number): Promise<void> => {
    void router.preloadRoute(buildLink(prNumber));
    void router.navigate(buildLink(prNumber));
    await settle();
  };
  const goBack = async (): Promise<void> => {
    router.history.back();
    await settle();
  };
  return {
    reads,
    hover,
    click,
    leave,
    openSettings,
    searchInbox,
    hoverAndClickAtOnce,
    goBack,
  };
}

/** The page's own modules load on its first render, which a busy machine stretches. */
const FIRST_RENDER_MS = 20_000;

async function findBrief(): Promise<void> {
  await screen.findAllByRole(
    "heading",
    { level: 1, name: briefFixture.pr.title },
    { timeout: FIRST_RENDER_MS },
  );
}

afterEach(() => {
  vi.unstubAllGlobals();
  // The wanted pull request outlives a test: point at one no test uses.
  setWantedPull({ repoId: REPO_ID, prNumber: 99 }, true);
});

describe(
  "diff downloads a hover starts",
  { timeout: 2 * FIRST_RENDER_MS },
  () => {
    it("keeps one alive when the pointer crosses three rows", async () => {
      const { reads, hover } = await renderApp();

      await hover(1);
      await hover(2);
      await hover(3);

      expect(reads).toEqual({ started: [1, 2, 3], aborted: [1, 2] });
    });

    it("serves the click on the hovered row from the same request", async () => {
      const { reads, hover, click } = await renderApp();

      await hover(1);
      await click(1);
      await findBrief();

      expect(reads).toEqual({ started: [1], aborted: [] });
    });

    it("runs on once opened, through another hover and leaving the page", async () => {
      const { reads, hover, click, leave } = await renderApp();

      await hover(1);
      await click(1);
      await findBrief();
      await hover(2);
      await leave();
      await click(1);

      expect(reads).toEqual({ started: [1, 2], aborted: [2] });
    });

    it("ends when another row is opened without a hover", async () => {
      const { reads, hover, click } = await renderApp();

      await hover(1);
      await click(2);

      expect(reads).toEqual({ started: [1, 2], aborted: [1] });
    });

    it("starts again when the pointer comes back to a row", async () => {
      const { reads, hover } = await renderApp();

      await hover(1);
      await hover(2);
      await hover(1);

      expect(reads).toEqual({ started: [1, 2, 1], aborted: [1, 2] });
    });

    it("skips every row left before its brief landed", async () => {
      const brief = holdRead();
      const { reads, hover } = await renderApp({ brief: brief.reply });

      await hover(1);
      await hover(2);
      brief.land();
      await settle();

      expect(reads).toEqual({ started: [2], aborted: [] });
    });

    it("never ends one opened while its brief was still loading", async () => {
      const brief = holdRead();
      const { reads, hover, click } = await renderApp({ brief: brief.reply });

      await hover(1);
      await click(1);
      brief.land();
      await findBrief();
      await hover(2);

      expect(reads).toEqual({ started: [1, 2], aborted: [] });
    });

    it("ends when the viewer leaves for a page that is no pull request", async () => {
      const { reads, hover, openSettings } = await renderApp();

      await hover(1);
      await openSettings();

      expect(reads).toEqual({ started: [1], aborted: [1] });
    });

    it("runs on through a search on the same page", async () => {
      const { reads, hover, searchInbox } = await renderApp();

      await hover(1);
      await searchInbox();

      expect(reads).toEqual({ started: [1], aborted: [] });
    });

    it("starts nothing for a brief that lands after the viewer left", async () => {
      const brief = holdRead();
      const { reads, hover, openSettings } = await renderApp({
        brief: brief.reply,
      });

      await hover(1);
      await openSettings();
      brief.land();
      await settle();

      expect(reads).toEqual({ started: [], aborted: [] });
    });

    it("never ends the open page's own while other rows are hovered", async () => {
      const { reads, hover, click } = await renderApp();

      await click(1);
      await findBrief();
      await hover(2);
      await hover(1);
      await hover(3);

      expect(reads).toEqual({ started: [1, 2, 3], aborted: [2] });
    });

    it("never ends an opened one for a row crossed before its page shows", async () => {
      const session = holdRead();
      const { reads, hover, click } = await renderApp({
        session: session.reply,
      });

      await hover(1);
      await click(1);
      await hover(2);

      expect(reads).toEqual({ started: [1, 2], aborted: [] });
    });

    it("never ends an opened one through a fast click, back and more hovers", async () => {
      const { reads, hoverAndClickAtOnce, goBack, hover } = await renderApp();

      await hoverAndClickAtOnce(1);
      await goBack();
      await hover(2);
      await hover(1);
      await hover(3);

      expect(reads).toEqual({ started: [1, 2, 3], aborted: [2] });
    });
  },
);
