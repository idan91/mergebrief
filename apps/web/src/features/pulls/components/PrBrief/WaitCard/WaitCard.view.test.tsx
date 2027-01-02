// @vitest-environment jsdom
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { DiffViews } from "@web/components/DiffRows/types";
import { readDiffView } from "@web/features/brief";
import { writeSingleKeyShortcutsOn } from "@web/utils/single-key-shortcuts";
import { makeFileDiff } from "./changed-files/test-utils";
import { PINNED_ROW_SELECTOR } from "./files-reading/consts";
import { makeWaitPage, type WaitPageOverrides } from "./test-utils";

/** One file with both sides to pair, one with additions alone. */
const DIFF = [
  makeFileDiff("src/app.ts", { added: 1, removed: 1 }),
  makeFileDiff("src/new.ts", { added: 1 }),
].join("\n");
const TO_SPLIT = "Switch to split view";
const TO_UNIFIED = "Switch to unified view";
const VIEW_KEY = "d";
const VIEW_KEYCAP = "D";

function renderWait(overrides?: WaitPageOverrides): void {
  render(makeWaitPage(DIFF, overrides));
}

function getSwitch(): HTMLElement {
  return screen.getByTestId("wait-diff-view");
}

function getListedFile(name: RegExp): HTMLElement {
  const row = within(screen.getByTestId("diff-files")).getByRole("button", {
    name,
  });
  const file = row.closest("li");
  if (file === null) {
    throw new Error("a file row sits in a list item");
  }
  return file;
}

function readFileView(name: RegExp): string | undefined {
  return within(getListedFile(name)).getByRole("table").dataset["view"];
}

function readNotice(): string {
  return screen.getByTestId("diff-view-notice").textContent;
}

interface ReadLinePlacement {
  /** Where the open file's pinned row ends: lines above it are covered. */
  pinnedRowBottom: number;
  /** Where the first removed line starts in each view. */
  unifiedTop: number;
  splitTop: number;
}

const LINE_HEIGHT = 22;

/**
 * Lays out the first file's rows as a reader partway down it would see them:
 * its context line under the pinned row, its removed line the first one clear
 * of it. jsdom lays nothing out, and every other box stays at the origin.
 */
function stubReadLine(placement: ReadLinePlacement): void {
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(
    function measure(this: HTMLElement) {
      if (this.matches(PINNED_ROW_SELECTOR)) {
        return new DOMRect(0, 0, 0, placement.pinnedRowBottom);
      }
      const split = this.closest("table")?.dataset["view"] === "split";
      const removedTop = split ? placement.splitTop : placement.unifiedTop;
      if (this.matches('[data-line-old="1"], [data-line-new="1"]')) {
        return new DOMRect(0, removedTop - LINE_HEIGHT, 0, LINE_HEIGHT);
      }
      if (this.matches('[data-line-old="2"]')) {
        return new DOMRect(0, removedTop, 0, LINE_HEIGHT);
      }
      if (this.matches('[data-line-new="2"]')) {
        return new DOMRect(0, removedTop + LINE_HEIGHT, 0, LINE_HEIGHT);
      }
      return new DOMRect();
    },
  );
}

/** Frames the page asked for and has not been given. */
const pendingFrames: FrameRequestCallback[] = [];

/** Makes whatever the page measures `width` wide, as a narrow or a wide list would be. */
function stubListWidth(width: number): void {
  vi.stubGlobal(
    "ResizeObserver",
    class implements ResizeObserver {
      readonly #report: ResizeObserverCallback;

      constructor(report: ResizeObserverCallback) {
        this.#report = report;
      }

      observe(target: Element): void {
        Object.defineProperty(target, "clientWidth", {
          configurable: true,
          value: width,
        });
        vi.spyOn(target, "getBoundingClientRect").mockReturnValue(
          DOMRect.fromRect({ width }),
        );
        this.#report([], this);
      }

      unobserve(): void {
        pendingFrames.length = 0;
      }

      disconnect(): void {
        pendingFrames.length = 0;
      }
    },
  );
}

function runFrames(): void {
  act(() => {
    for (const frame of pendingFrames.splice(0)) {
      frame(0);
    }
  });
}

function clearCookies(): void {
  for (const pair of document.cookie.split("; ")) {
    const name = pair.split("=")[0] ?? "";
    document.cookie = `${name}=; Path=/; Max-Age=0`;
  }
}

beforeEach(() => {
  Element.prototype.scrollIntoView = vi.fn();
  pendingFrames.length = 0;
  vi.stubGlobal("requestAnimationFrame", (frame: FrameRequestCallback) =>
    pendingFrames.push(frame),
  );
  vi.stubGlobal("cancelAnimationFrame", () => undefined);
});

afterEach(() => {
  cleanup();
  clearCookies();
  writeSingleKeyShortcutsOn(true);
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  Reflect.deleteProperty(Element.prototype, "scrollIntoView");
});

describe("WaitCard diff view", () => {
  it("draws every diff unified and names split as the switch's target", () => {
    renderWait();

    expect(readFileView(/app\.ts/)).toBe(DiffViews.UNIFIED);
    expect(readFileView(/new\.ts/)).toBe(DiffViews.UNIFIED);
    expect(getSwitch().getAttribute("aria-label")).toBe(TO_SPLIT);
    expect(getSwitch().dataset["target"]).toBe(DiffViews.SPLIT);
    expect(getSwitch().getAttribute("aria-keyshortcuts")).toBe(VIEW_KEY);
  });

  it("pairs a changed file's sides once the switch is clicked", () => {
    renderWait();

    fireEvent.click(getSwitch());

    expect(readFileView(/app\.ts/)).toBe(DiffViews.SPLIT);
    expect(getSwitch().getAttribute("aria-label")).toBe(TO_UNIFIED);
    expect(getSwitch().dataset["target"]).toBe(DiffViews.UNIFIED);
  });

  it("heads each side of a paired table with its own columns", () => {
    renderWait();

    fireEvent.click(getSwitch());

    const table = within(getListedFile(/app\.ts/)).getByRole("table");
    const headers = within(table)
      .getAllByRole("columnheader")
      .map((header) => header.textContent);
    expect(headers).toEqual([
      "Old line",
      "Removed content",
      "New line",
      "Added content",
    ]);
  });

  it("leaves a file with one side unified under the split view", () => {
    renderWait();

    fireEvent.click(getSwitch());

    expect(readFileView(/new\.ts/)).toBe(DiffViews.UNIFIED);
  });

  it("switches the view on the d key and back on a second press", () => {
    renderWait();

    fireEvent.keyDown(document.body, { key: VIEW_KEY });
    expect(readFileView(/app\.ts/)).toBe(DiffViews.SPLIT);

    fireEvent.keyDown(document.body, { key: VIEW_KEY });
    expect(readFileView(/app\.ts/)).toBe(DiffViews.UNIFIED);
  });

  it("switches the view on the d key with Caps Lock on", () => {
    renderWait();

    fireEvent.keyDown(document.body, { key: VIEW_KEYCAP });

    expect(readFileView(/app\.ts/)).toBe(DiffViews.SPLIT);
  });

  it("takes the d key from the browser when it switches the view", () => {
    renderWait();

    const leftToBrowser = fireEvent.keyDown(document.body, { key: VIEW_KEY });

    expect(leftToBrowser).toBe(false);
  });

  it("switches once however long the d key is held", () => {
    renderWait();

    fireEvent.keyDown(document.body, { key: VIEW_KEY });
    fireEvent.keyDown(document.body, { key: VIEW_KEY, repeat: true });

    expect(readFileView(/app\.ts/)).toBe(DiffViews.SPLIT);
  });

  it("leaves the view alone while d is typed into the filter", () => {
    renderWait();
    const [filter] = screen.getAllByRole("searchbox", { name: "Filter files" });
    if (filter === undefined) {
      throw new Error("the page holds a filter field");
    }

    fireEvent.keyDown(filter, { key: VIEW_KEY });

    expect(readFileView(/app\.ts/)).toBe(DiffViews.UNIFIED);
  });

  it("leaves the view alone with single-key shortcuts off", () => {
    writeSingleKeyShortcutsOn(false);
    renderWait();

    fireEvent.keyDown(document.body, { key: VIEW_KEY });

    expect(readFileView(/app\.ts/)).toBe(DiffViews.UNIFIED);
  });

  it("names no d key on the switch with single-key shortcuts off", () => {
    writeSingleKeyShortcutsOn(false);
    renderWait();

    expect(getSwitch().hasAttribute("aria-keyshortcuts")).toBe(false);
  });

  it("keeps the switch while the filter matches no file", () => {
    renderWait();
    const [filter] = screen.getAllByRole("searchbox", { name: "Filter files" });
    if (filter === undefined) {
      throw new Error("the page holds a filter field");
    }

    fireEvent.change(filter, { target: { value: "no such path" } });

    expect(getSwitch().getAttribute("aria-label")).toBe(TO_SPLIT);
  });

  it("names the d key among the rail's key hints", () => {
    renderWait();

    const hints = screen.getByTestId("file-key-hints");
    expect(within(hints).getByText(VIEW_KEYCAP)).toBeTruthy();
    expect(within(hints).getByText("Diff view")).toBeTruthy();
  });
});

describe("WaitCard diff view preference", () => {
  it("stores the chosen view where the Brief reads its own", () => {
    renderWait();

    fireEvent.click(getSwitch());

    expect(readDiffView()).toBe(DiffViews.SPLIT);
  });

  it("opens on the view the reader chose last", () => {
    renderWait();
    fireEvent.click(getSwitch());
    cleanup();

    renderWait();

    expect(readFileView(/app\.ts/)).toBe(DiffViews.SPLIT);
    expect(getSwitch().getAttribute("aria-label")).toBe(TO_UNIFIED);
  });

  it("draws a deep link's view over the stored one", () => {
    renderWait({ diffSearch: DiffViews.SPLIT });

    expect(readFileView(/app\.ts/)).toBe(DiffViews.SPLIT);
    expect(readDiffView()).toBe(DiffViews.UNIFIED);
  });

  it("shows the switch at once, unavailable while the diff loads", () => {
    render(makeWaitPage(null));

    fireEvent.click(getSwitch());

    expect(getSwitch().getAttribute("aria-disabled")).toBe("true");
    expect(getSwitch().hasAttribute("inert")).toBe(false);
    expect(getSwitch().hasAttribute("aria-keyshortcuts")).toBe(false);
    expect(readDiffView()).toBe(DiffViews.UNIFIED);
  });

  it("leaves the stored view alone on the d key while the diff loads", () => {
    render(makeWaitPage(null));

    fireEvent.keyDown(document.body, { key: VIEW_KEY });

    expect(readDiffView()).toBe(DiffViews.UNIFIED);
  });

  it("leaves the d key to the browser while the diff loads", () => {
    render(makeWaitPage(null));

    const leftToBrowser = fireEvent.keyDown(document.body, { key: VIEW_KEY });

    expect(leftToBrowser).toBe(true);
  });

  it("drops the deep link once the reader chooses a view", () => {
    const clearDiffParam = vi.fn();
    renderWait({ diffSearch: DiffViews.SPLIT, clearDiffParam });

    fireEvent.click(getSwitch());

    expect(clearDiffParam).toHaveBeenCalledOnce();
    expect(readFileView(/app\.ts/)).toBe(DiffViews.UNIFIED);
    expect(readDiffView()).toBe(DiffViews.UNIFIED);
  });
});

describe("WaitCard diff view on a narrow list", () => {
  const NARROW_LIST_PX = 358;

  it("draws a stored split view unified where two sides have no room", () => {
    stubListWidth(NARROW_LIST_PX);
    renderWait({ diffSearch: DiffViews.SPLIT });

    runFrames();

    expect(readFileView(/app\.ts/)).toBe(DiffViews.UNIFIED);
  });

  it("names no view key and draws no switch before the first frame", () => {
    stubListWidth(NARROW_LIST_PX);
    renderWait();

    const hints = screen.getByTestId("file-key-hints");
    expect(within(hints).queryByText(VIEW_KEYCAP)).toBeNull();
    expect(screen.queryByTestId("wait-diff-view")).toBeNull();
  });

  it("draws no switch where two sides have no room", () => {
    stubListWidth(NARROW_LIST_PX);
    renderWait();

    runFrames();

    expect(screen.queryByTestId("wait-diff-view")).toBeNull();
  });

  it("draws no switch on a loading list with no room for two sides", () => {
    stubListWidth(NARROW_LIST_PX);
    render(makeWaitPage(null));

    runFrames();

    expect(screen.queryByTestId("wait-diff-view")).toBeNull();
    expect(screen.getByRole("button", { name: "Collapse all" })).toBeTruthy();
  });

  it("leaves the d key out of the rail's hints where the switch is gone", () => {
    stubListWidth(NARROW_LIST_PX);
    renderWait();

    runFrames();

    const hints = screen.getByTestId("file-key-hints");
    expect(within(hints).queryByText(VIEW_KEYCAP)).toBeNull();
    expect(within(hints).getByText("J")).toBeTruthy();
  });

  it("draws the switch on a list just wide enough for two sides", () => {
    stubListWidth(500);
    renderWait();

    runFrames();

    expect(getSwitch().getAttribute("aria-label")).toBe(TO_SPLIT);
  });

  it("leaves the choice and the notice alone on the d key", () => {
    stubListWidth(NARROW_LIST_PX);
    renderWait();
    runFrames();

    fireEvent.keyDown(document.body, { key: VIEW_KEY });

    expect(readDiffView()).toBe(DiffViews.UNIFIED);
    expect(readNotice()).toBe("");
  });

  it("leaves the d key to the browser where the switch is gone", () => {
    stubListWidth(NARROW_LIST_PX);
    renderWait();
    runFrames();

    const leftToBrowser = fireEvent.keyDown(document.body, { key: VIEW_KEY });

    expect(leftToBrowser).toBe(true);
  });

  it("pairs the sides once the list measures wide enough", () => {
    stubListWidth(900);
    renderWait({ diffSearch: DiffViews.SPLIT });

    runFrames();

    expect(readFileView(/app\.ts/)).toBe(DiffViews.SPLIT);
  });
});

describe("WaitCard diff view switch", () => {
  it("says nothing about the view on load and names it after a switch", () => {
    renderWait();
    expect(readNotice()).toBe("");

    fireEvent.click(getSwitch());
    expect(readNotice()).toBe("Split view");

    fireEvent.click(getSwitch());
    expect(readNotice()).toBe("Unified view");
  });

  it("announces the view politely, in its own region", () => {
    renderWait();

    expect(
      screen.getByTestId("diff-view-notice").getAttribute("aria-live"),
    ).toBe("polite");
  });

  it("holds the current file's place on screen across a switch", () => {
    const scrollBy = vi.spyOn(window, "scrollBy").mockReturnValue();
    renderWait();
    vi.spyOn(getListedFile(/app\.ts/), "getBoundingClientRect")
      .mockReturnValueOnce(new DOMRect(0, 300, 0, 0))
      .mockReturnValue(new DOMRect(0, 420, 0, 0));

    fireEvent.click(getSwitch());

    expect(scrollBy).toHaveBeenCalledWith({ top: 120, behavior: "instant" });
  });

  it("holds the line being read in place, not the top of its file", () => {
    const scrollBy = vi.spyOn(window, "scrollBy").mockReturnValue();
    renderWait();
    stubReadLine({ pinnedRowBottom: 92, unifiedTop: 82, splitTop: 60 });

    fireEvent.click(getSwitch());

    expect(readFileView(/app\.ts/)).toBe("split");
    expect(scrollBy).toHaveBeenCalledWith({ top: -22, behavior: "instant" });
  });

  it("holds a file's end in place once its lines are past its pinned row", () => {
    const scrollBy = vi.spyOn(window, "scrollBy").mockReturnValue();
    renderWait();
    vi.spyOn(getListedFile(/app\.ts/), "getBoundingClientRect")
      .mockReturnValueOnce(new DOMRect(0, -350, 0, 410))
      .mockReturnValue(new DOMRect(0, -350, 0, 360));

    fireEvent.click(getSwitch());

    expect(scrollBy).toHaveBeenCalledWith({ top: -50, behavior: "instant" });
  });

  it("scrolls nowhere when the switch moves the current file nowhere", () => {
    const scrollBy = vi.spyOn(window, "scrollBy").mockReturnValue();
    renderWait();

    fireEvent.click(getSwitch());

    expect(scrollBy).not.toHaveBeenCalled();
  });
});
