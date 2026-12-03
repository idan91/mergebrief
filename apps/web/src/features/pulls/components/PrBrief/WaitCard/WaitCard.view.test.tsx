// @vitest-environment jsdom
import {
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
import { makeWaitPage, type WaitPageOverrides } from "./test-utils";

/** One file with both sides to pair, one with additions alone. */
const DIFF = [
  makeFileDiff("src/app.ts", { added: 1, removed: 1 }),
  makeFileDiff("src/new.ts", { added: 1 }),
].join("\n");
const TO_SPLIT = "Switch to split view";
const TO_UNIFIED = "Switch to unified view";
const VIEW_KEY = "d";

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

function clearCookies(): void {
  for (const pair of document.cookie.split("; ")) {
    const name = pair.split("=")[0] ?? "";
    document.cookie = `${name}=; Path=/; Max-Age=0`;
  }
}

beforeEach(() => {
  Element.prototype.scrollIntoView = vi.fn();
  vi.stubGlobal("requestAnimationFrame", () => 0);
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

  it("names the d key among the rail's key hints", () => {
    renderWait();

    const hints = screen.getByTestId("file-key-hints");
    expect(within(hints).getByText(VIEW_KEY)).toBeTruthy();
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

  it("drops the deep link once the reader chooses a view", () => {
    const clearDiffParam = vi.fn();
    renderWait({ diffSearch: DiffViews.SPLIT, clearDiffParam });

    fireEvent.click(getSwitch());

    expect(clearDiffParam).toHaveBeenCalledOnce();
    expect(readFileView(/app\.ts/)).toBe(DiffViews.UNIFIED);
    expect(readDiffView()).toBe(DiffViews.UNIFIED);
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

  it("scrolls nowhere when the switch moves the current file nowhere", () => {
    const scrollBy = vi.spyOn(window, "scrollBy").mockReturnValue();
    renderWait();

    fireEvent.click(getSwitch());

    expect(scrollBy).not.toHaveBeenCalled();
  });
});
