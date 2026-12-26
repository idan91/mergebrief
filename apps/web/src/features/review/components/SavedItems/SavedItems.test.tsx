// @vitest-environment jsdom
import type {
  ClearSavedItemResponse,
  ReadSavedItemsResponse,
  SetSavedItemResponse,
} from "contract";
import { focusManager, onlineManager } from "@tanstack/react-query";
import {
  act,
  fireEvent,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { SavedItemTargetKinds } from "types/reviews";
import type { Equals } from "types/utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { z } from "zod/v4";

import { buildViewerQueryOptions } from "@web/features/account/queries";
import {
  briefFixture,
  makeProductDiff,
  mountBriefView,
} from "@web/features/brief/test-utils";
import { resetMediaQueries, setMediaQueryMatches } from "@web/test/setup";
import type { ReadsWireFields } from "@web/test/wire-fields";
import { MAIN_CONTENT_ID } from "@web/utils/main-content";
import type {
  clearSavedItemSchema,
  savedItemSchema,
  savedItemsSchema,
  setSavedItemSchema,
} from "../../session/saved-items/schemas";
import { SAVED_ITEMS_FRESH_MS } from "../../session/saved-items/queries";
import {
  makeSavedResult,
  makeViewer,
  makeWireItem,
  mountExplainedBrief,
  mountSavedBrief,
  stubSavedItemsServer,
  type SavedItemsServer,
} from "../../session/saved-items/test-utils";
import type { WireSavedItem } from "../../session/saved-items/types";

const PINS = {
  item: true satisfies Equals<z.output<typeof savedItemSchema>, WireSavedItem>,
  read: true satisfies ReadsWireFields<
    z.output<typeof savedItemsSchema>,
    ReadSavedItemsResponse
  >,
  set: true satisfies ReadsWireFields<
    z.output<typeof setSavedItemSchema>,
    SetSavedItemResponse
  >,
  clear: true satisfies Equals<
    z.output<typeof clearSavedItemSchema>,
    ClearSavedItemResponse
  >,
};
void PINS;

const GROUP_TITLE = "Fix the cross-param leak";
const outcomeItem = makeWireItem({
  id: "outcome",
  kind: SavedItemTargetKinds.OUTCOME,
  targetId: "15:1",
});
const groupItem = makeWireItem({ wording: "Failed refreshes" });

let main: HTMLElement;

beforeEach(() => {
  setMediaQueryMatches("(prefers-reduced-motion: reduce)", true);
  main = document.createElement("main");
  main.id = MAIN_CONTENT_ID;
  main.tabIndex = -1;
  document.body.append(main);
});

afterEach(() => {
  resetMediaQueries();
  main.remove();
  vi.unstubAllGlobals();
});

function getList() {
  return within(screen.getByRole("dialog", { name: "Saved for later" }));
}

function queryList() {
  return screen.queryByRole("dialog", { name: "Saved for later" });
}

function findOpener() {
  return screen.findByRole("button", { name: /^Saved for later, \d/ });
}

function queryOpener() {
  return screen.queryByRole("button", { name: /^Saved for later, \d/ });
}

async function openList() {
  const opener = await findOpener();
  fireEvent.click(opener);
  await waitFor(() =>
    expect(queryList()?.contains(document.activeElement)).toBe(true),
  );
  return { opener, list: getList() };
}

function openSubmit() {
  fireEvent.click(screen.getByRole("button", { name: "Submit" }));
  fireEvent.click(screen.getByRole("button", { name: /^Continue/ }));
  return within(screen.getByRole("dialog", { name: "Submit review" }));
}

describe("SavedItems", () => {
  it("counts what is saved in the header and lists it privately", async () => {
    stubSavedItemsServer([groupItem, outcomeItem], makeSavedResult());
    await mountExplainedBrief();
    await screen.findByRole("article", { name: "Refresh" });
    const { opener, list } = await openList();

    expect(opener.closest("header")).toBeTruthy();
    expect(opener.textContent).toBe("2");
    expect(list.getByText("Only you can see this.")).toBeTruthy();
    const rows = list.getAllByRole("listitem");
    expect(rows.map((row) => row.textContent)).toEqual([
      `1${GROUP_TITLE}Change group · 2 chunksFailed refreshes`,
      "RefreshExplanation pointNo note",
    ]);
  });

  it("shows no button while nothing is saved", async () => {
    const server = stubSavedItemsServer();
    await mountSavedBrief();
    await waitFor(() => expect(server.calls.length).toBeGreaterThan(0));
    await screen.findByRole("button", { name: /Start read-through/ });
    expect(queryOpener()).toBeNull();
  });

  it("closes the list and goes to the outcome a title names", async () => {
    stubSavedItemsServer([outcomeItem], makeSavedResult());
    await mountExplainedBrief();
    const card = await screen.findByRole("article", { name: "Refresh" });
    const { list } = await openList();
    fireEvent.click(list.getByRole("button", { name: "Refresh" }));

    expect(queryList()).toBeNull();
    expect(document.activeElement).toBe(
      within(card).getByRole("heading", { name: "Refresh" }),
    );
  });

  it("toggles from its button and returns there on Escape", async () => {
    stubSavedItemsServer([groupItem]);
    await mountSavedBrief();
    const { opener } = await openList();
    expect(opener.getAttribute("aria-expanded")).toBe("true");
    fireEvent.click(opener);
    expect(queryList()).toBeNull();

    await openList();
    fireEvent.keyDown(document.activeElement ?? opener, { key: "Escape" });
    expect(queryList()).toBeNull();
    expect(document.activeElement).toBe(opener);
  });

  it("says when the code changed and when a change is gone", async () => {
    const changed = makeWireItem({ status: "premise-changed" });
    const gone = makeWireItem({
      id: "gone",
      status: "provisional",
      wording: "Check timeout",
    });
    stubSavedItemsServer([changed, gone]);
    await mountSavedBrief();
    const { list } = await openList();

    const rows = list.getAllByRole("listitem");
    expect(rows.map((row) => row.textContent)).toEqual([
      `1${GROUP_TITLE}Change group · 2 chunksCode changed sinceNo note`,
      "Not found in the current versionChange groupCheck timeout",
    ]);
    const goneRow = within(
      list.getByRole("button", { name: "Remove “Check timeout”" })
        .parentElement ?? document.body,
    );
    expect(goneRow.getAllByRole("button")).toHaveLength(1);
  });

  it("names an outcome whose explanation is not shown", async () => {
    stubSavedItemsServer([outcomeItem]);
    await mountSavedBrief();
    const { list } = await openList();
    expect(
      list.getByText("Part of an explanation that isn’t shown here"),
    ).toBeTruthy();
  });

  it("removes one of two items on the same group", async () => {
    const other = makeWireItem({ id: "other", wording: "Keyboard selection" });
    const server = stubSavedItemsServer([groupItem, other]);
    await mountSavedBrief();
    const { opener, list } = await openList();
    const [remove] = list.getAllByRole("button", {
      name: `Remove “${GROUP_TITLE}”`,
    });
    if (remove === undefined) {
      throw new Error("expected a remove button");
    }
    fireEvent.click(remove);

    await waitFor(() =>
      expect(list.queryByText("Failed refreshes")).toBeNull(),
    );
    expect(list.getByText("Keyboard selection")).toBeTruthy();
    expect(opener.textContent).toBe("1");
    expect(document.activeElement).toBe(
      list.getByRole("heading", { name: "Saved for later" }),
    );
    expect(server.calls.at(-1)).toMatchObject({
      method: "DELETE",
      id: "first",
      body: { expectedVersion: 3 },
    });
  });

  it("closes with the last item and puts focus on the page", async () => {
    stubSavedItemsServer([groupItem]);
    await mountSavedBrief();
    const { opener, list } = await openList();
    fireEvent.click(list.getByRole("button", { name: /^Remove/ }));

    await waitFor(() => expect(opener.isConnected).toBe(false));
    expect(queryList()).toBeNull();
    expect(document.activeElement).toBe(main);
  });

  it("keeps an item and says so when it cannot be removed", async () => {
    const server = stubSavedItemsServer([groupItem]);
    server.intercept = ({ method }) =>
      method === "DELETE" ? new Response(null, { status: 500 }) : undefined;
    await mountSavedBrief();
    const { list } = await openList();
    fireEvent.click(list.getByRole("button", { name: /^Remove/ }));

    await screen.findByText("Couldn’t remove this. Try again.");
    expect(list.getByText("Failed refreshes")).toBeTruthy();
  });

  it("stops offering removal once the pull request moved on", async () => {
    const server = stubSavedItemsServer([groupItem]);
    server.intercept = ({ method }) =>
      method === "DELETE"
        ? Response.json(
            { code: "pr-changed-since-read", error: "Conflict" },
            { status: 409 },
          )
        : undefined;
    await mountSavedBrief();
    const { list } = await openList();
    fireEvent.click(list.getByRole("button", { name: /^Remove/ }));

    await waitFor(() =>
      expect(list.queryByRole("button", { name: /^Remove/ })).toBeNull(),
    );
    expect(list.getByText("Failed refreshes")).toBeTruthy();
  });

  it("drops saved text when the server revokes access", async () => {
    const server = stubSavedItemsServer([groupItem]);
    await mountSavedBrief();
    const { list } = await openList();
    server.intercept = () => new Response(null, { status: 403 });
    fireEvent.click(list.getByRole("button", { name: /^Remove/ }));

    await screen.findByText(/Your saved changes are unavailable/);
    await waitFor(() =>
      expect(screen.queryByText("Failed refreshes")).toBeNull(),
    );
  });

  it("says when saved changes did not load, on the page and on Submit", async () => {
    const server = stubSavedItemsServer([groupItem]);
    server.intercept = () => new Response(null, { status: 500 });
    const view = await mountSavedBrief({ submitReview: vi.fn() });
    await screen.findByText(/Your saved changes are unavailable/);
    const submit = openSubmit();
    await submit.findByText(/Your saved changes are unavailable/);

    server.intercept = undefined;
    await act(() => view.queryClient.refetchQueries());
    const reminder = await submit.findByText(/1 change saved for later\./);
    expect(reminder).toBeDefined();
  });

  it("says nothing to a reviewer who cannot have saved changes", async () => {
    const server = stubSavedItemsServer();
    server.intercept = () => new Response(null, { status: 404 });
    await mountSavedBrief({ submitReview: vi.fn() });
    await waitFor(() => expect(server.calls.length).toBeGreaterThan(0));
    openSubmit();
    expect(screen.queryByText(/saved changes are unavailable/)).toBeNull();
  });

  it("drops saved text when another person signs in", async () => {
    const server = stubSavedItemsServer([groupItem]);
    const view = await mountSavedBrief();
    await openList();
    server.items = [];
    view.queryClient.setQueryData(
      buildViewerQueryOptions().queryKey,
      makeViewer("other"),
    );

    await waitFor(() =>
      expect(screen.queryByText("Failed refreshes")).toBeNull(),
    );
    expect(queryOpener()).toBeNull();
    expect(server.calls.at(-1)?.viewer).toBe("other");
  });

  it("closes the list while the brief moves to another revision", async () => {
    stubSavedItemsServer([groupItem]);
    const view = await mountSavedBrief();
    const { opener } = await openList();
    view.rerender({ revisionPending: true });
    expect(queryList()).toBeNull();
    expect(opener.getAttribute("aria-disabled")).toBe("true");

    view.rerender({ revisionPending: false });
    expect(opener.getAttribute("aria-disabled")).not.toBe("true");
    expect(opener.getAttribute("aria-expanded")).toBe("false");
  });

  it("keeps Product diff on ordinary briefs without an explanation", async () => {
    await mountBriefView({
      brief: { ...briefFixture, productDiff: makeProductDiff() },
    });
    expect(
      await screen.findByRole("button", { name: /Product diff/ }),
    ).toBeTruthy();
  });

  it("reminds on Submit and opens the list from there", async () => {
    const submitReview = vi.fn();
    stubSavedItemsServer([groupItem]);
    await mountSavedBrief({ submitReview });
    await findOpener();
    const submit = openSubmit();
    expect(submit.getByText(/1 change saved for later\./)).toBeTruthy();
    fireEvent.click(submit.getByRole("button", { name: "Show list" }));

    await waitFor(() =>
      expect(getList().getByText("Failed refreshes")).toBeTruthy(),
    );
    const closing = screen.queryByRole("dialog", { name: "Submit review" });
    expect(closing?.closest("[inert]")).toBeTruthy();
    expect(submitReview).not.toHaveBeenCalled();
  });

  it("says nothing on Submit while nothing is saved", async () => {
    const server = stubSavedItemsServer();
    await mountSavedBrief({ submitReview: vi.fn() });
    await waitFor(() => expect(server.calls.length).toBeGreaterThan(0));
    const submit = openSubmit();
    expect(submit.queryByText(/saved for later/)).toBeNull();
  });
});

describe("the saved list between steps", () => {
  const SAVE = `Save “${GROUP_TITLE}” for later`;
  const SAVED = `Saved for later: ${GROUP_TITLE}`;

  afterEach(() => {
    focusManager.setFocused(undefined);
    vi.restoreAllMocks();
  });

  function countReads(server: SavedItemsServer) {
    return server.calls.filter(({ method }) => method === "GET").length;
  }

  async function pressFocusKey(active: boolean) {
    await act(async () => {
      fireEvent.keyDown(window, { key: "z" });
    });
    await waitFor(() =>
      expect(screen.queryByTestId("focus-indicator") !== null).toBe(active),
    );
  }

  /** Leaving focus mode draws the change's card again, and its bookmark with it. */
  async function redrawCard() {
    await pressFocusKey(true);
    await pressFocusKey(false);
  }

  async function findBookmark(name: string) {
    const bookmark = await screen.findByRole("button", { name });
    await waitFor(() =>
      expect(bookmark.getAttribute("aria-disabled")).not.toBe("true"),
    );
    return bookmark;
  }

  async function openPanel(name: string) {
    fireEvent.click(await findBookmark(name));
    return within(
      await screen.findByRole("dialog", { name: "Saved for later" }),
    );
  }

  function passFreshness() {
    const later = Date.now() + SAVED_ITEMS_FRESH_MS;
    vi.spyOn(Date, "now").mockImplementation(() => later);
  }

  it("is read once for all of them", async () => {
    const server = stubSavedItemsServer([groupItem]);
    await mountSavedBrief();
    const before = await findBookmark(SAVED);
    await redrawCard();
    expect(await findBookmark(SAVED)).not.toBe(before);
    expect(countReads(server)).toBe(1);
  });

  it("is not read again by a step that writes the address", async () => {
    const server = stubSavedItemsServer([groupItem]);
    const view = await mountSavedBrief();
    await findBookmark(SAVED);
    view.rerender({ revisionPending: true });
    view.rerender({ revisionPending: false });
    expect(await findOpener()).toBeTruthy();
    await waitFor(() => expect(view.queryClient.isFetching()).toBe(0));
    expect(countReads(server)).toBe(1);
  });

  it("is read again when the connection returns", async () => {
    const server = stubSavedItemsServer();
    await mountSavedBrief();
    await findBookmark(SAVE);
    server.items = [groupItem];
    await act(async () => {
      onlineManager.setOnline(false);
      onlineManager.setOnline(true);
    });
    expect(await findBookmark(SAVED)).toBeTruthy();
  });

  it("shows each of the reader's own writes at once", async () => {
    const server = stubSavedItemsServer();
    await mountSavedBrief();
    const panel = await openPanel(SAVE);
    await panel.findByText("Saved for later");
    const note = panel.getByRole("textbox", { name: "Note (optional)" });
    fireEvent.change(note, { target: { value: "Ask why" } });
    fireEvent.submit(note);
    await waitFor(() => expect(queryList()).toBeNull());

    await redrawCard();
    const again = await openPanel(SAVED);
    const kept = again.getByRole<HTMLInputElement>("textbox", {
      name: "Note (optional)",
    });
    expect(kept.value).toBe("Ask why");
    fireEvent.click(again.getByRole("button", { name: "Remove" }));
    await waitFor(() => expect(queryList()).toBeNull());

    await redrawCard();
    expect(await findBookmark(SAVE)).toBeTruthy();
    expect(countReads(server)).toBe(1);
  });

  it("is read again by a control that appears once it is old", async () => {
    const server = stubSavedItemsServer();
    await mountSavedBrief();
    await findBookmark(SAVE);
    server.items = [groupItem];
    passFreshness();
    await redrawCard();
    expect(await findBookmark(SAVED)).toBeTruthy();
    expect(countReads(server)).toBe(2);
  });

  it("is read again by the next control after a read that failed", async () => {
    const server = stubSavedItemsServer([groupItem]);
    const view = await mountSavedBrief();
    await findBookmark(SAVED);
    server.intercept = () => new Response(null, { status: 500 });
    await act(() => view.queryClient.refetchQueries());
    server.intercept = undefined;
    const failed = countReads(server);
    await redrawCard();
    await waitFor(() => expect(countReads(server)).toBe(failed + 1));
  });

  it("is read again when the reader returns to the page", async () => {
    const server = stubSavedItemsServer();
    await mountSavedBrief();
    await findBookmark(SAVE);
    server.items = [groupItem];
    await act(async () => {
      focusManager.setFocused(false);
      focusManager.setFocused(true);
    });
    expect(await findBookmark(SAVED)).toBeTruthy();
  });

  it("is read again by Submit, which counts what is saved", async () => {
    const server = stubSavedItemsServer([groupItem]);
    await mountSavedBrief({ submitReview: vi.fn() });
    await findBookmark(SAVED);
    server.items = [groupItem, outcomeItem];
    const submit = openSubmit();
    const reminder = await submit.findByText(/2 changes saved for later\./);
    expect(reminder).toBeTruthy();
    expect(countReads(server)).toBe(2);
  });
});
