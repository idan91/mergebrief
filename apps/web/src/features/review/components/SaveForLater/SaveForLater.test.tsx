// @vitest-environment jsdom
import {
  act,
  cleanup,
  fireEvent,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { SavedItemTargetKinds } from "types/reviews";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { MOBILE_QUERY } from "@web/hooks/useMobileViewport";
import { resetMediaQueries, setMediaQueryMatches } from "@web/test/setup";
import {
  applyCall,
  makeSavedResult,
  makeWireItem,
  mountExplainedBrief,
  mountSavedBrief,
  SAVED_ITEMS_PATH,
  SAVED_ITEMS_SPAN,
  stubSavedItemsServer,
  type SavedItemsServer,
} from "../../session/saved-items/test-utils";

const REDUCED_MOTION = "(prefers-reduced-motion: reduce)";
const SAVE_GROUP = "Save “Fix the cross-param leak” for later";
const SAVED_GROUP = "Saved for later: Fix the cross-param leak";
const CHANGED_ELSEWHERE =
  "This was changed somewhere else. Check it, then try again.";
const GROUP_TARGET = { kind: SavedItemTargetKinds.QUESTION, id: "g1" };
const OUTCOME_TARGET = { kind: SavedItemTargetKinds.OUTCOME, id: "15:1" };

beforeEach(() => {
  setMediaQueryMatches(REDUCED_MOTION, true);
});

afterEach(() => {
  vi.unstubAllGlobals();
  resetMediaQueries();
});

function getPanel() {
  return within(screen.getByRole("dialog", { name: "Saved for later" }));
}

function queryPanel() {
  return screen.queryByRole("dialog", { name: "Saved for later" });
}

function getNote() {
  return getPanel().getByRole<HTMLInputElement>("textbox", {
    name: "Note (optional)",
  });
}

function listWrites(server: SavedItemsServer) {
  return server.calls.filter(({ method }) => method !== "GET");
}

async function findReady(name: string) {
  const button = await screen.findByRole("button", { name });
  await waitFor(() =>
    expect(button.getAttribute("aria-disabled")).not.toBe("true"),
  );
  return button;
}

async function pressSave(name = SAVE_GROUP) {
  const button = await findReady(name);
  button.focus();
  fireEvent.click(button);
  await screen.findByRole("dialog", { name: "Saved for later" });
  return button;
}

async function pressEscape() {
  await act(async () => {
    fireEvent.keyDown(document.activeElement ?? document.body, {
      key: "Escape",
    });
  });
}

function typeNote(value: string) {
  fireEvent.change(getNote(), { target: { value } });
}

describe("SaveForLater", () => {
  it.each([true, false])(
    "saves on the first press with phone layout set to %s",
    async (phone) => {
      setMediaQueryMatches(MOBILE_QUERY, phone);
      const server = stubSavedItemsServer();
      await mountSavedBrief();
      const button = await pressSave();

      await getPanel().findByText("Saved for later");
      expect(button.getAttribute("aria-label")).toBe(SAVED_GROUP);
      const [write, ...rest] = listWrites(server);
      expect(rest).toEqual([]);
      expect(write?.method).toBe("PUT");
      expect(write?.url).toMatch(
        /^\/api\/repos\/42\/pulls\/7\/session\/saved-items\/[a-f0-9-]{36}\?base=base&head=head$/,
      );
      expect(write?.body).toEqual({ target: GROUP_TARGET });
      expect(server.calls[0]?.url).toBe(SAVED_ITEMS_PATH + SAVED_ITEMS_SPAN);
      for (const { viewer } of server.calls) {
        expect(viewer).toBe("reader");
      }

      // A phone's keyboard would cover the panel that says it was saved.
      const focused = phone
        ? screen.getByRole("dialog", { name: "Saved for later" })
        : getNote();
      await waitFor(() => expect(document.activeElement).toBe(focused));
    },
  );

  it("keeps a note on Enter and gives focus back to the button", async () => {
    const server = stubSavedItemsServer();
    await mountSavedBrief();
    const button = await pressSave();
    typeNote("  Does the timer stop?  ");
    fireEvent.submit(getNote());

    await waitFor(() => expect(queryPanel()).toBeNull());
    expect(document.activeElement).toBe(button);
    expect(server.items.map(({ wording }) => wording)).toEqual([
      "Does the timer stop?",
    ]);
    expect(listWrites(server)).toHaveLength(2);
    expect(listWrites(server)[1]?.body).toEqual({
      expectedVersion: 1,
      wording: "Does the timer stop?",
    });
  });

  it("keeps a note when Escape closes the panel", async () => {
    const server = stubSavedItemsServer();
    await mountSavedBrief();
    const button = await pressSave();
    typeNote("Check the retry");
    await pressEscape();

    expect(queryPanel()).toBeNull();
    expect(document.activeElement).toBe(button);
    await waitFor(() =>
      expect(server.items[0]?.wording).toBe("Check the retry"),
    );
  });

  it("keeps a note when the brief leaves the page", async () => {
    const server = stubSavedItemsServer([makeWireItem()]);
    await mountSavedBrief();
    await pressSave(SAVED_GROUP);
    typeNote("Check the retry");
    cleanup();

    await waitFor(() =>
      expect(server.items[0]?.wording).toBe("Check the retry"),
    );
  });

  it("opens a saved change with its note and writes nothing", async () => {
    const server = stubSavedItemsServer([makeWireItem({ wording: "Ask why" })]);
    await mountSavedBrief();
    await pressSave(SAVED_GROUP);
    expect(getNote().value).toBe("Ask why");
    expect(getNote().maxLength).toBe(2000);
    fireEvent.click(getPanel().getByRole("button", { name: "Done" }));

    await waitFor(() => expect(queryPanel()).toBeNull());
    expect(listWrites(server)).toEqual([]);
  });

  it("removes a note that is emptied and keeps the change", async () => {
    const server = stubSavedItemsServer([makeWireItem({ wording: "Ask why" })]);
    await mountSavedBrief();
    await pressSave(SAVED_GROUP);
    typeNote("");
    fireEvent.submit(getNote());

    await waitFor(() => expect(queryPanel()).toBeNull());
    expect(listWrites(server)[0]?.body).toEqual({ expectedVersion: 3 });
    expect(server.items).toMatchObject([{ id: "first", wording: undefined }]);
    await pressSave(SAVED_GROUP);
    expect(getNote().value).toBe("");
  });

  it("removes the change at its saved version", async () => {
    const server = stubSavedItemsServer([makeWireItem()]);
    await mountSavedBrief();
    const button = await pressSave(SAVED_GROUP);
    fireEvent.click(getPanel().getByRole("button", { name: "Remove" }));

    await waitFor(() => expect(queryPanel()).toBeNull());
    expect(button.getAttribute("aria-label")).toBe(SAVE_GROUP);
    expect(document.activeElement).toBe(button);
    expect(listWrites(server)).toMatchObject([
      { method: "DELETE", id: "first", body: { expectedVersion: 3 } },
    ]);
  });

  it("takes no words and no Done while a removal is out", async () => {
    const server = stubSavedItemsServer([makeWireItem({ wording: "Ask why" })]);
    let release: () => void = () => undefined;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    const answer = globalThis.fetch;
    vi.stubGlobal("fetch", async (url: string, init: RequestInit = {}) => {
      if (init.method === "DELETE") {
        await held;
      }
      return answer(url, init);
    });
    await mountSavedBrief();
    await pressSave(SAVED_GROUP);
    fireEvent.click(getPanel().getByRole("button", { name: "Remove" }));

    expect(getNote().readOnly).toBe(true);
    fireEvent.submit(getNote());
    release();

    await waitFor(() => expect(queryPanel()).toBeNull());
    await waitFor(() => expect(server.items).toEqual([]));
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 50));
    });
    expect(listWrites(server).map(({ method }) => method)).toEqual(["DELETE"]);
  });

  it("shows what another tab wrote before a second try removes it", async () => {
    const server = stubSavedItemsServer([makeWireItem()]);
    await mountSavedBrief();
    await pressSave(SAVED_GROUP);
    const noted = makeWireItem({ version: 4, wording: "Ask why" });
    server.intercept = ({ method }) => {
      if (method !== "DELETE") {
        return undefined;
      }
      server.items = [noted];
      server.intercept = undefined;
      return Response.json(
        { code: "saved-item-changed", error: "Conflict" },
        { status: 409 },
      );
    };
    fireEvent.click(getPanel().getByRole("button", { name: "Remove" }));

    const alert = await getPanel().findByRole("alert");
    expect(alert.textContent).toBe(CHANGED_ELSEWHERE);
    expect(getNote().value).toBe("Ask why");
    expect(getPanel().queryByRole("button", { name: "Try again" })).toBeNull();

    fireEvent.click(getPanel().getByRole("button", { name: "Remove" }));
    await waitFor(() => expect(queryPanel()).toBeNull());
    expect(listWrites(server).at(-1)?.body).toEqual({ expectedVersion: 4 });
  });

  /** Another tab changes the note while words sit unsaved in this one. */
  async function typeOverOtherTab() {
    const server = stubSavedItemsServer([makeWireItem({ wording: "Ask why" })]);
    const view = await mountSavedBrief();
    await pressSave(SAVED_GROUP);
    typeNote("Mine");
    server.items = [makeWireItem({ version: 4, wording: "Theirs" })];
    server.intercept = ({ body, method }) =>
      method === "PUT" && body?.expectedVersion !== server.items[0]?.version
        ? Response.json(
            { code: "saved-item-changed", error: "Conflict" },
            { status: 409 },
          )
        : undefined;
    return { server, view };
  }

  it("never writes over another tab's note by closing", async () => {
    const { server } = await typeOverOtherTab();
    fireEvent.submit(getNote());
    const alert = await getPanel().findByRole("alert");
    expect(alert.textContent).toBe(CHANGED_ELSEWHERE);
    await pressEscape();
    await screen.findByText(CHANGED_ELSEWHERE);
    expect(server.items[0]?.wording).toBe("Theirs");

    await pressSave(SAVED_GROUP);
    expect(getNote().value).toBe("Mine");
    fireEvent.click(getPanel().getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(server.items[0]?.wording).toBe("Mine"));
  });

  it("asks first when the list already holds another tab's note", async () => {
    const { server, view } = await typeOverOtherTab();
    await act(() => view.queryClient.refetchQueries());
    await pressEscape();

    await screen.findByText(CHANGED_ELSEWHERE);
    expect(server.items[0]?.wording).toBe("Theirs");
  });

  it("adds an early note to the bookmark still being saved", async () => {
    const server = stubSavedItemsServer();
    let release: () => void = () => undefined;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    const answer = globalThis.fetch;
    vi.stubGlobal("fetch", async (url: string, init: RequestInit = {}) => {
      if (init.method === "PUT") {
        await held;
      }
      return answer(url, init);
    });
    const { queryClient } = await mountSavedBrief();
    await pressSave();
    typeNote("Check the retry");
    cleanup();
    // The page is gone, and its list with it, before the first save answers.
    await waitFor(() =>
      expect(queryClient.getQueriesData({ queryKey: ["saved-items"] })).toEqual(
        [],
      ),
    );
    release();

    await waitFor(() =>
      expect(server.items.map(({ wording }) => wording)).toEqual([
        "Check the retry",
      ]),
    );
    expect(listWrites(server)).toHaveLength(2);
  });

  it("saves an outcome and describes the button by its heading", async () => {
    const server = stubSavedItemsServer([], makeSavedResult());
    await mountExplainedBrief();
    const card = within(
      await screen.findByRole("article", { name: "Refresh" }),
    );
    const button = await card.findByRole("button", {
      name: "Save for later",
      description: "Refresh",
    });
    await waitFor(() =>
      expect(button.getAttribute("aria-disabled")).not.toBe("true"),
    );
    fireEvent.click(button);

    await waitFor(() => expect(button.textContent).toBe("Saved"));
    expect(listWrites(server)[0]?.body).toEqual({
      target: OUTCOME_TARGET,
    });
  });

  it("keeps the note and says so when it cannot be saved", async () => {
    const server = stubSavedItemsServer([makeWireItem()]);
    await mountSavedBrief();
    await pressSave(SAVED_GROUP);
    server.intercept = ({ method }) =>
      method === "PUT" ? new Response(null, { status: 500 }) : undefined;
    typeNote("Check the retry");
    fireEvent.submit(getNote());

    const alert = await getPanel().findByRole("alert");
    expect(alert.textContent).toBe("Couldn’t save your note. Try again.");
    expect(getNote().value).toBe("Check the retry");
    expect(screen.getAllByText("Couldn’t save your note. Try again.")).toEqual([
      alert,
    ]);

    server.intercept = undefined;
    fireEvent.click(getPanel().getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(queryPanel()).toBeNull());
    expect(server.items[0]?.wording).toBe("Check the retry");
  });

  it("says a note was lost after the panel closed, and keeps it", async () => {
    const server = stubSavedItemsServer([makeWireItem()]);
    await mountSavedBrief();
    await pressSave(SAVED_GROUP);
    server.intercept = ({ method }) =>
      method === "PUT" ? new Response(null, { status: 500 }) : undefined;
    typeNote("Check the retry");
    await pressEscape();

    await screen.findByText("Couldn’t save your note. Try again.");
    await pressSave(SAVED_GROUP);
    expect(getNote().value).toBe("Check the retry");
  });

  it("treats a save whose reply was lost as saved", async () => {
    const server = stubSavedItemsServer();
    server.intercept = (call) => {
      if (call.method === "PUT") {
        applyCall(server, call);
        throw new Error("Connection closed");
      }
      return undefined;
    };
    await mountSavedBrief();
    const button = await pressSave();

    await waitFor(() =>
      expect(button.getAttribute("aria-label")).toBe(SAVED_GROUP),
    );
    expect(getPanel().queryByRole("alert")).toBeNull();
    expect(listWrites(server)).toHaveLength(1);
    expect(server.items).toHaveLength(1);
  });

  it("tries again under the same id when a save never landed", async () => {
    const server = stubSavedItemsServer();
    server.intercept = ({ method }) => {
      if (method === "PUT") {
        throw new Error("Connection closed");
      }
      return undefined;
    };
    await mountSavedBrief();
    await pressSave();
    await getPanel().findByRole("alert");
    expect(getPanel().getByText("Not saved yet")).toBeTruthy();
    expect(getPanel().queryByRole("button", { name: "Remove" })).toBeNull();

    server.intercept = undefined;
    fireEvent.click(getPanel().getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(server.items).toHaveLength(1));
    const [first, second] = listWrites(server);
    expect(second?.id).toBe(first?.id);
  });

  it("saves under a new id after a removal loses its reply", async () => {
    const server = stubSavedItemsServer([makeWireItem()]);
    await mountSavedBrief();
    const button = await pressSave(SAVED_GROUP);
    server.intercept = (call) => {
      if (call.method === "DELETE") {
        applyCall(server, call);
        throw new Error("Connection closed");
      }
      return undefined;
    };
    fireEvent.click(getPanel().getByRole("button", { name: "Remove" }));
    await waitFor(() =>
      expect(button.getAttribute("aria-label")).toBe(SAVE_GROUP),
    );

    await pressSave();
    await waitFor(() => expect(server.items).toHaveLength(1));
    expect(server.items[0]?.id).not.toBe("first");
  });

  it("stops saving once the pull request moved on", async () => {
    const server = stubSavedItemsServer([makeWireItem({ wording: "Ask why" })]);
    await mountSavedBrief();
    await pressSave(SAVED_GROUP);
    server.intercept = ({ method }) =>
      method === "PUT"
        ? Response.json(
            { code: "pr-changed-since-read", error: "Conflict" },
            { status: 409 },
          )
        : undefined;
    typeNote("Check the retry");
    fireEvent.submit(getNote());

    await waitFor(() => expect(getNote().readOnly).toBe(true));
    expect(getNote().value).toBe("Check the retry");
    expect(getPanel().queryByRole("button", { name: "Remove" })).toBeNull();
  });

  it.each([403, 404, 500])(
    "offers nothing when saved items answer %s",
    async (status) => {
      const server = stubSavedItemsServer();
      server.intercept = () => new Response(null, { status });
      await mountSavedBrief();
      await waitFor(() => expect(server.calls.length).toBeGreaterThan(0));

      await waitFor(() =>
        expect(screen.queryByRole("button", { name: SAVE_GROUP })).toBeNull(),
      );
      expect(
        screen.getByRole("button", { name: /Start read-through/ }),
      ).toBeTruthy();
    },
  );

  it("offers nothing new on a brief that is read only", async () => {
    stubSavedItemsServer();
    await mountSavedBrief({ readOnly: { reason: "Closed" } });
    await screen.findByRole("heading", { name: "Fix the cross-param leak" });
    await waitFor(() =>
      expect(screen.queryByRole("button", { name: SAVE_GROUP })).toBeNull(),
    );
  });

  it("does not take another revision's item for this change", async () => {
    stubSavedItemsServer([makeWireItem({ status: "provisional" })]);
    await mountSavedBrief();
    expect(await findReady(SAVE_GROUP)).toBeTruthy();
  });
});
