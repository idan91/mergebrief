// @vitest-environment jsdom
import { useQuery, type QueryClient } from "@tanstack/react-query";
import {
  act,
  fireEvent,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { InboxArchivedFilters, InboxLayouts, InboxSorts } from "types/inbox";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { renderInRouter } from "../../../../test/router";
import { buildInboxQueryOptions } from "../../queries";
import { wireInboxPageFixture as WIRE_PAGE } from "../../test-utils";
import {
  InboxStates,
  type InboxQueryParams,
  type InboxState,
} from "../../types";
import { readInboxEmptiness } from "../../utils";
import { InboxList } from ".";
import { DOUBLE_CLICK_MS } from "./consts";

const PAGE_SIZE = 3;
const FIRST_LIST: InboxQueryParams = {};
const ARCHIVED_LIST: InboxQueryParams = { archived: InboxArchivedFilters.ONLY };

const fetchMock = vi.fn<typeof fetch>();

beforeEach(() => {
  vi.stubGlobal("fetch", fetchMock);
  vi.stubGlobal(
    "matchMedia",
    vi.fn(() => ({ matches: true, addEventListener: vi.fn() })),
  );
});

afterEach(() => {
  fetchMock.mockReset();
});

interface FakeServer {
  /** The Inbox reads asked for so far. */
  readonly countReads: () => number;
  /** Leaves every later read unanswered until `answerReads`. */
  readonly holdReads: () => void;
  readonly answerReads: () => Promise<void>;
  /** Makes every later read fail. */
  readonly failReads: () => void;
  /** Writes on these pull requests are refused. */
  readonly refused: Set<number>;
}

/** An API of `count` rows whose reads answer with the rows as they stood when asked. */
function startServer(
  count: number,
  archivedAtStart: readonly number[] = [],
): FakeServer {
  const numbers = Array.from({ length: count }, (_, index) => index + 1);
  const present = new Set(numbers);
  const archived = new Set(archivedAtStart);
  const refused = new Set<number>();
  let reads = 0;
  let readsFail = false;
  let gate = Promise.resolve();
  let openGate = (): void => undefined;

  function buildPage(url: URL): string {
    const only = url.searchParams.get("archived") === "only";
    const page = Number(url.searchParams.get("page") ?? "1");
    const inView = numbers.filter(
      (number) => present.has(number) && archived.has(number) === only,
    );
    const start = (page - 1) * PAGE_SIZE;
    return JSON.stringify({
      ...WIRE_PAGE,
      items: inView.slice(start, start + PAGE_SIZE).map((prNumber) => ({
        ...WIRE_PAGE.items[0],
        prNumber,
        title: `PR ${String(prNumber)}`,
        viewerCanDelete: true,
      })),
      page,
      pageSize: PAGE_SIZE,
      total: inView.length,
      archivedTotal: archived.size,
      counts: {
        ...WIRE_PAGE.counts,
        new: [...present].filter((number) => !archived.has(number)).length,
      },
    });
  }

  function write(path: string, method: string | undefined): Response {
    const prNumber = Number(/\/pulls\/(\d+)/.exec(path)?.[1]);
    if (refused.has(prNumber)) {
      return new Response('{"code":"internal-error"}', { status: 500 });
    }
    if (method === "DELETE") {
      present.delete(prNumber);
    } else if (path.endsWith("/unarchive")) {
      archived.delete(prNumber);
    } else {
      archived.add(prNumber);
    }
    return new Response('{"ok":true}', { status: 200 });
  }

  fetchMock.mockImplementation(async (input, init) => {
    const target = input instanceof Request ? input.url : String(input);
    const url = new URL(target, "http://x");
    if (url.pathname !== "/api/inbox") {
      return write(url.pathname, init?.method);
    }
    reads += 1;
    if (readsFail) {
      throw new TypeError("fetch failed");
    }
    const body = buildPage(url);
    const signal = init?.signal;
    const aborted = new Promise<never>((_, reject) => {
      signal?.addEventListener("abort", () => reject(signal.reason as Error));
    });
    await Promise.race([gate, aborted]);
    return new Response(body, {
      status: 200,
      headers: { "content-type": "application/json" },
    });
  });

  return {
    refused,
    countReads: () => reads,
    failReads: () => {
      readsFail = true;
    },
    holdReads: () => {
      gate = new Promise((resolve) => {
        openGate = resolve;
      });
    },
    answerReads: async () => {
      await act(async () => {
        openGate();
        await gate;
      });
    },
  };
}

/** The list over the real query, with the totals Home prints beside it. */
function LiveInbox({ params }: { params: InboxQueryParams }) {
  const { data, isRefetchError } = useQuery(buildInboxQueryOptions(params));
  if (data?.kind !== InboxStates.READY) {
    return null;
  }
  const { page } = data;
  const archived = params.archived ?? InboxArchivedFilters.HIDE;
  return (
    <>
      <output data-testid="totals">{`${String(page.total)} rows, ${String(page.counts.new)} new`}</output>
      <output data-testid="read">{isRefetchError ? "failed" : "good"}</output>
      <output data-testid="emptiness">
        {readInboxEmptiness(page, 0, archived)}
      </output>
      <InboxList
        archived={archived}
        items={page.items}
        layout={InboxLayouts.MIXED}
        pageKey={JSON.stringify(params)}
        pageSize={page.pageSize}
        params={params}
        sort={InboxSorts.UPDATED}
        total={page.total}
      />
    </>
  );
}

async function renderInbox(
  params: InboxQueryParams = FIRST_LIST,
): Promise<QueryClient> {
  const { queryClient } = await renderInRouter(<LiveInbox params={params} />);
  await screen.findAllByTestId("inbox-row");
  return queryClient;
}

function readTitles(): string[] {
  return screen
    .queryAllByTestId("inbox-row")
    .map((row) => /PR \d+/.exec(row.textContent)?.[0] ?? "");
}

function readPageNumbers(state: InboxState | undefined): number[] {
  if (state?.kind !== InboxStates.READY) {
    throw new Error("no page");
  }
  return state.page.items.map((item) => item.prNumber);
}

function readTotals(): string | null {
  return screen.getByTestId("totals").textContent;
}

function readToast(): string | null {
  const [line] = within(screen.getByTestId("inbox-toast")).getAllByRole(
    "status",
  );
  return line?.textContent ?? null;
}

async function click(element: HTMLElement): Promise<void> {
  await act(async () => {
    fireEvent.click(element);
  });
}

/** Presses and clicks with the pointer, as one click of a mouse or a finger. */
async function press(
  element: HTMLElement,
  spot: { readonly clientX: number; readonly clientY: number },
  at: number,
): Promise<void> {
  const clock = vi.spyOn(performance, "now").mockReturnValue(at);
  fireEvent.pointerDown(element, spot);
  clock.mockRestore();
  await act(async () => {
    fireEvent.click(element, { ...spot, detail: 1 });
  });
}

/** Opens the row's menu and picks an action, by keyboard: no pointer presses. */
async function pickRowAction(title: string, action: string): Promise<void> {
  const row = screen
    .getAllByTestId("inbox-row")
    .find((candidate) => candidate.textContent.includes(title));
  if (row === undefined) {
    throw new Error(`no row ${title}`);
  }
  const trigger = within(row).getByRole("button", { name: "More actions" });
  await act(async () => {
    trigger.focus();
  });
  await click(trigger);
  await click(screen.getByRole("menuitem", { name: action }));
}

async function archiveTicked(titles: readonly string[]): Promise<void> {
  for (const title of titles) {
    await click(screen.getByRole("checkbox", { name: `Select ${title}` }));
  }
  await click(
    screen.getByRole("button", { name: `Archive ${String(titles.length)}` }),
  );
}

describe("rows that went, ahead of the re-read", () => {
  it("drops an archived row before the one re-read lands", async () => {
    const server = startServer(7);
    await renderInbox();
    server.holdReads();
    const readsBefore = server.countReads();

    await pickRowAction("PR 1", "Archive");

    await waitFor(() => {
      expect(readTitles()).toEqual(["PR 2", "PR 3"]);
    });
    // The review counts are the server's: they change with its answer.
    expect(readTotals()).toBe("6 rows, 7 new");
    expect(server.countReads()).toBe(readsBefore + 1);

    await server.answerReads();
    await waitFor(() => {
      expect(readTitles()).toEqual(["PR 2", "PR 3", "PR 4"]);
    });
    expect(readTotals()).toBe("6 rows, 6 new");
    expect(server.countReads()).toBe(readsBefore + 1);
  });

  it("drops a deleted row the same way", async () => {
    const server = startServer(7);
    await renderInbox();
    server.holdReads();

    await pickRowAction("PR 2", "Delete");
    const dialog = await screen.findByRole("dialog");
    await click(within(dialog).getByRole("button", { name: /delete/i }));

    await waitFor(() => {
      expect(readTitles()).toEqual(["PR 1", "PR 3"]);
    });
    expect(readTotals()).toBe("6 rows, 7 new");
  });

  it("drops an unarchived row from the archived view", async () => {
    const server = startServer(5, [4, 5]);
    await renderInbox(ARCHIVED_LIST);
    server.holdReads();

    await pickRowAction("PR 4", "Unarchive");

    await waitFor(() => {
      expect(readTitles()).toEqual(["PR 5"]);
    });
  });

  it("keeps a fully archived page until the re-read, never an empty list", async () => {
    const server = startServer(7);
    await renderInbox();
    server.holdReads();

    await archiveTicked(["PR 1", "PR 2", "PR 3"]);
    await screen.findByText("Archived 3");

    expect(readTitles()).toEqual(["PR 1", "PR 2", "PR 3"]);
    expect(screen.getByTestId("emptiness").textContent).toBe("rows");

    await server.answerReads();
    await waitFor(() => {
      expect(readTitles()).toEqual(["PR 4", "PR 5", "PR 6"]);
    });
  });

  it("a refused write leaves the row, its counts and the line it announces", async () => {
    const server = startServer(7);
    server.refused.add(1);
    await renderInbox();
    const readsBefore = server.countReads();

    await pickRowAction("PR 1", "Archive");

    await waitFor(() => {
      expect(readToast()).toBe("Archive failed; the row is still here");
    });
    expect(readTitles()).toEqual(["PR 1", "PR 2", "PR 3"]);
    expect(readTotals()).toBe("7 rows, 7 new");
    expect(server.countReads()).toBe(readsBefore);
  });

  it("a list that could not be updated still says so once a row dropped", async () => {
    const server = startServer(7);
    const queryClient = await renderInbox();
    server.failReads();
    await act(async () => {
      await queryClient.refetchQueries({ queryKey: ["inbox"] });
    });
    await waitFor(() => {
      expect(screen.getByTestId("read").textContent).toBe("failed");
    });

    await pickRowAction("PR 1", "Archive");

    await waitFor(() => {
      expect(readTitles()).toEqual(["PR 2", "PR 3"]);
    });
    expect(screen.getByTestId("read").textContent).toBe("failed");
  });

  it("a partly refused selection drops only the rows that went", async () => {
    const server = startServer(7);
    server.refused.add(2);
    await renderInbox();
    server.holdReads();

    await archiveTicked(["PR 1", "PR 2"]);

    await waitFor(() => {
      expect(readTitles()).toEqual(["PR 2", "PR 3"]);
    });
    await waitFor(() => {
      expect(readToast()).toContain("Archived 1 of 2; 1 failed");
    });
    expect(readTotals()).toBe("6 rows, 7 new");
  });

  it("a poll asked before the write and answered after it brings no row back", async () => {
    const server = startServer(7);
    const queryClient = await renderInbox();
    server.holdReads();
    act(() => {
      void queryClient.refetchQueries({ queryKey: ["inbox"] });
    });

    await pickRowAction("PR 1", "Archive");
    await waitFor(() => {
      expect(readTitles()).toEqual(["PR 2", "PR 3"]);
    });
    const shown: string[][] = [];
    const stopWatching = queryClient
      .getQueryCache()
      .subscribe(() => shown.push(readTitles()));
    await server.answerReads();
    await waitFor(() => {
      expect(readTitles()).toEqual(["PR 2", "PR 3", "PR 4"]);
    });
    stopWatching();

    expect(shown.flat()).not.toContain("PR 1");
  });

  it("a list being opened as the row went is kept without it and re-read", async () => {
    const server = startServer(7);
    const queryClient = await renderInbox();
    server.holdReads();
    const opened = buildInboxQueryOptions({ sort: InboxSorts.GENERATED });
    const opening = queryClient.fetchQuery(opened);

    await pickRowAction("PR 1", "Archive");
    await server.answerReads();
    const answered = await opening;

    expect(readPageNumbers(answered)).toEqual([1, 2, 3]);
    const stored = queryClient.getQueryState(opened.queryKey);
    expect(readPageNumbers(stored?.data)).toEqual([2, 3]);
    expect(stored?.isInvalidated).toBe(true);
  });

  it("an Undo puts the rows back where they were, ahead of its re-read", async () => {
    const server = startServer(7);
    await renderInbox();
    await archiveTicked(["PR 1", "PR 3"]);
    await waitFor(() => {
      expect(readTitles()).toEqual(["PR 2", "PR 4", "PR 5"]);
    });
    server.holdReads();

    await click(screen.getByRole("button", { name: "Undo" }));

    await waitFor(() => {
      expect(readTitles()).toEqual(["PR 1", "PR 2", "PR 3"]);
    });
    await server.answerReads();
    await waitFor(() => {
      expect(readTotals()).toBe("7 rows, 7 new");
    });
    expect(readTitles()).toEqual(["PR 1", "PR 2", "PR 3"]);
  });

  it("an Undo the server refuses leaves the rows archived", async () => {
    const server = startServer(7);
    await renderInbox();
    await pickRowAction("PR 1", "Archive");
    await waitFor(() => {
      expect(readTitles()).toEqual(["PR 2", "PR 3", "PR 4"]);
    });
    server.refused.add(1);

    await click(screen.getByRole("button", { name: "Undo" }));

    await waitFor(() => {
      expect(readToast()).toContain("Unarchive failed");
    });
    expect(readTitles()).toEqual(["PR 2", "PR 3", "PR 4"]);
  });

  it("hands focus to the heading and announces the archive as before", async () => {
    const server = startServer(7);
    await renderInbox();
    server.holdReads();

    await pickRowAction("PR 1", "Archive");
    await waitFor(() => {
      expect(readTitles()).toEqual(["PR 2", "PR 3"]);
    });

    await waitFor(() => {
      expect(document.activeElement).toBe(
        screen.getByRole("heading", { name: "Briefs" }),
      );
    });
    expect(readToast()).toContain(
      "Archived; it comes back when a new brief lands",
    );
  });

  it("a double click archives one row and never acts on the next", async () => {
    const server = startServer(7);
    await renderInbox();
    server.holdReads();
    const [trigger] = screen.getAllByRole("button", { name: "More actions" });
    await press(trigger as HTMLElement, { clientX: 700, clientY: 100 }, 0);
    const spot = { clientX: 700, clientY: 140 };
    await press(screen.getByRole("menuitem", { name: "Archive" }), spot, 0);
    await waitFor(() => {
      expect(readTitles()).toEqual(["PR 2", "PR 3"]);
    });
    const next = screen.getByRole("checkbox", { name: "Select PR 2" });

    await press(next, spot, DOUBLE_CLICK_MS - 1);
    expect((next as HTMLInputElement).checked).toBe(false);

    // Elsewhere, or from the keyboard, a click is a click.
    await click(next);
    expect((next as HTMLInputElement).checked).toBe(true);
    await press(next, { clientX: 700, clientY: 400 }, DOUBLE_CLICK_MS - 1);
    expect((next as HTMLInputElement).checked).toBe(false);
  });
});
