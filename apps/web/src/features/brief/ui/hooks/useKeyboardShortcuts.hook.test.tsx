// @vitest-environment jsdom
// The hook half of the C-shortcut contract: without a section to jump to
// (local path) the key is a no-op that must NOT be swallowed: the early
// return sits before preventDefault, which the pure resolver tests cannot
// reach.
import { cleanup, fireEvent, render, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, onTestFinished, vi } from "vitest";

import { Callout } from "@web/components/Callout";
import { writeSingleKeyShortcutsOn } from "@web/utils/single-key-shortcuts";

import { SHORTCUTS_LIVE_ATTRIBUTE } from "./consts";
import {
  useKeyboardShortcuts,
  type KeyboardShortcutsOptions,
} from "./useKeyboardShortcuts";

function options(
  overrides: Partial<KeyboardShortcutsOptions>,
): KeyboardShortcutsOptions {
  return {
    chunkIds: ["c1"],
    groupBoundaries: [0],
    getActiveChunkId: () => null,
    disabled: false,
    sheetOpen: false,
    focusModeActive: false,
    jumpToChunk: vi.fn(),
    toggleFocusMode: vi.fn(),
    toggleHelp: vi.fn(),
    markViewed: vi.fn(),
    markViewedAvailable: true,
    ...overrides,
  };
}

function pressC(): KeyboardEvent {
  const event = new KeyboardEvent("keydown", { key: "c", cancelable: true });
  window.dispatchEvent(event);
  return event;
}

describe("useKeyboardShortcuts C dispatch", () => {
  it("does not swallow C while no conversation jump is wired", () => {
    renderHook(() => useKeyboardShortcuts(options({})));
    const event = pressC();
    expect(event.defaultPrevented).toBe(false);
  });

  it("consumes C and jumps when the section is wired", () => {
    const jumpToConversation = vi.fn();
    renderHook(() => useKeyboardShortcuts(options({ jumpToConversation })));
    const event = pressC();
    expect(event.defaultPrevented).toBe(true);
    expect(jumpToConversation).toHaveBeenCalledTimes(1);
  });
});

describe("useKeyboardShortcuts inside an overlay", () => {
  it("leaves a key pressed inside a dialog to the dialog", () => {
    const dialog = document.createElement("div");
    dialog.setAttribute("role", "dialog");
    const button = document.createElement("button");
    dialog.append(button);
    document.body.append(dialog);
    const toggleFocusMode = vi.fn();
    renderHook(() => useKeyboardShortcuts(options({ toggleFocusMode })));

    const event = new KeyboardEvent("keydown", {
      key: "z",
      bubbles: true,
      cancelable: true,
    });
    button.dispatchEvent(event);

    expect(toggleFocusMode).not.toHaveBeenCalled();
    expect(event.defaultPrevented).toBe(false);
    dialog.remove();
  });

  it("an expanded disclosure button keeps the page's keys", () => {
    const toggle = document.createElement("button");
    toggle.setAttribute("aria-expanded", "true");
    document.body.append(toggle);
    const toggleFocusMode = vi.fn();
    renderHook(() => useKeyboardShortcuts(options({ toggleFocusMode })));

    toggle.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "z",
        bubbles: true,
        cancelable: true,
      }),
    );

    expect(toggleFocusMode).toHaveBeenCalledTimes(1);
    toggle.remove();
  });
});

function readShortcutsLive(): boolean {
  return document.documentElement.hasAttribute(SHORTCUTS_LIVE_ATTRIBUTE);
}

describe("useKeyboardShortcuts live mark", () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("marks the root element only while the listener is bound", () => {
    cleanup();
    expect(readShortcutsLive()).toBe(false);

    const { unmount } = renderHook(() => useKeyboardShortcuts(options({})));
    expect(readShortcutsLive()).toBe(true);

    unmount();
    expect(readShortcutsLive()).toBe(false);
  });

  it("writes the mark after the listener is bound, never before", () => {
    const bind = vi.spyOn(window, "addEventListener");
    const mark = vi.spyOn(document.documentElement, "setAttribute");

    renderHook(() => useKeyboardShortcuts(options({})));

    const boundTypes: string[] = bind.mock.calls.map(([type]) => type);
    const keydownBind = boundTypes.indexOf("keydown");
    const markedNames = mark.mock.calls.map(([name]) => name);
    const liveMark = markedNames.indexOf(SHORTCUTS_LIVE_ATTRIBUTE);
    const boundAt = bind.mock.invocationCallOrder[keydownBind] ?? Infinity;
    const markedAt = mark.mock.invocationCallOrder[liveMark] ?? -Infinity;
    expect(markedAt).toBeGreaterThan(boundAt);
  });
});

function pressS(): KeyboardEvent {
  const event = new KeyboardEvent("keydown", { key: "s", cancelable: true });
  window.dispatchEvent(event);
  return event;
}

describe("useKeyboardShortcuts S dispatch", () => {
  it("does not swallow S while no sidebar toggle is wired", () => {
    renderHook(() => useKeyboardShortcuts(options({})));
    const event = pressS();
    expect(event.defaultPrevented).toBe(false);
  });

  it("consumes S and toggles when the sidebar is wired", () => {
    const toggleSidebar = vi.fn();
    renderHook(() => useKeyboardShortcuts(options({ toggleSidebar })));
    const event = pressS();
    expect(event.defaultPrevented).toBe(true);
    expect(toggleSidebar).toHaveBeenCalledTimes(1);
  });
});

describe("useKeyboardShortcuts click-input focus", () => {
  it("V still fires with focus parked on the Viewed checkbox", () => {
    // Clicking the checkbox leaves it focused; a blanket INPUT stand-down
    // would kill every shortcut right after un-checking a chunk.
    const markViewed = vi.fn();
    renderHook(() =>
      useKeyboardShortcuts(
        options({
          markViewed,
          focusModeActive: true,
          getActiveChunkId: () => "c1",
        }),
      ),
    );
    const checkbox = document.createElement("input");
    checkbox.type = "checkbox";
    document.body.append(checkbox);
    checkbox.focus();
    checkbox.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "v",
        cancelable: true,
        bubbles: true,
      }),
    );
    expect(markViewed).toHaveBeenCalledWith("c1");
    checkbox.remove();
  });

  it("reads the active chunk at keydown time, not at bind time", () => {
    // The getter exists so a position change never re-renders the host,
    // which only holds if the hook calls it per keystroke instead of
    // capturing one value when the listener binds.
    const jumpToChunk = vi.fn();
    let active: string | null = null;
    renderHook(() =>
      useKeyboardShortcuts(
        options({
          jumpToChunk,
          chunkIds: ["c1", "c2", "c3"],
          getActiveChunkId: () => active,
        }),
      ),
    );
    const pressJ = () =>
      window.dispatchEvent(
        new KeyboardEvent("keydown", { key: "j", cancelable: true }),
      );
    pressJ();
    expect(jumpToChunk).toHaveBeenLastCalledWith("c1");
    active = "c2";
    pressJ();
    expect(jumpToChunk).toHaveBeenLastCalledWith("c3");
  });

  it("keys pressed inside an open menu stand down", () => {
    const jumpToChunk = vi.fn();
    const toggleFocusMode = vi.fn();
    renderHook(() =>
      useKeyboardShortcuts(options({ jumpToChunk, toggleFocusMode })),
    );
    const menu = document.createElement("div");
    menu.setAttribute("role", "menu");
    const row = document.createElement("button");
    row.setAttribute("role", "menuitem");
    menu.append(row);
    document.body.append(menu);
    row.focus();
    for (const key of ["j", "z"]) {
      row.dispatchEvent(
        new KeyboardEvent("keydown", { key, cancelable: true, bubbles: true }),
      );
    }
    expect(jumpToChunk).not.toHaveBeenCalled();
    expect(toggleFocusMode).not.toHaveBeenCalled();
    menu.remove();
  });

  it("keys from a text input still stand down", () => {
    const jumpToChunk = vi.fn();
    renderHook(() => useKeyboardShortcuts(options({ jumpToChunk })));
    const field = document.createElement("input");
    field.type = "text";
    document.body.append(field);
    field.focus();
    field.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "j",
        cancelable: true,
        bubbles: true,
      }),
    );
    expect(jumpToChunk).not.toHaveBeenCalled();
    field.remove();
  });
});

function pressD(): KeyboardEvent {
  const event = new KeyboardEvent("keydown", { key: "d", cancelable: true });
  window.dispatchEvent(event);
  return event;
}

describe("useKeyboardShortcuts D dispatch", () => {
  it("does not swallow D while no diff view toggle is wired", () => {
    renderHook(() => useKeyboardShortcuts(options({})));
    const event = pressD();
    expect(event.defaultPrevented).toBe(false);
  });

  it("consumes D and toggles when the diff view is wired", () => {
    const toggleDiffView = vi.fn();
    renderHook(() => useKeyboardShortcuts(options({ toggleDiffView })));
    const event = pressD();
    expect(event.defaultPrevented).toBe(true);
    expect(toggleDiffView).toHaveBeenCalledTimes(1);
  });
});

describe("useKeyboardShortcuts with single-key shortcuts off", () => {
  afterEach(() => {
    writeSingleKeyShortcutsOn(true);
  });

  it("leaves a letter alone and still takes Escape", () => {
    writeSingleKeyShortcutsOn(false);
    const jumpToConversation = vi.fn();
    const toggleFocusMode = vi.fn();
    renderHook(() =>
      useKeyboardShortcuts(
        options({ jumpToConversation, toggleFocusMode, focusModeActive: true }),
      ),
    );

    const letter = pressC();
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));

    expect(letter.defaultPrevented).toBe(false);
    expect(jumpToConversation).not.toHaveBeenCalled();
    expect(toggleFocusMode).toHaveBeenCalledOnce();
  });
});

interface CoveringSidebar {
  anchor: HTMLButtonElement;
  dismissSidebar: () => void;
  closeCallout: () => void;
  /** A listener where the page's own shortcuts listen, after a tooltip's. */
  onPageKey: () => void;
}

/** The hook beside one open callout on a focused button. */
function renderBesideCallout(
  overrides: Partial<KeyboardShortcutsOptions>,
  interactive = false,
): CoveringSidebar {
  const anchor = document.createElement("button");
  document.body.append(anchor);
  const dismissSidebar = vi.fn();
  const closeCallout = vi.fn();
  const onPageKey = vi.fn();
  window.addEventListener("keydown", onPageKey);
  onTestFinished(() => {
    window.removeEventListener("keydown", onPageKey);
    anchor.remove();
  });
  render(
    <Callout anchor={anchor} interactive={interactive} onClose={closeCallout}>
      Label
    </Callout>,
  );
  renderHook(() =>
    useKeyboardShortcuts(
      options({ sidebarCovers: true, dismissSidebar, ...overrides }),
    ),
  );
  anchor.focus();
  return { anchor, dismissSidebar, closeCallout, onPageKey };
}

describe("useKeyboardShortcuts Escape past a tooltip", () => {
  it("closes a covering sidebar on the press that closes the tooltip", () => {
    const sidebar = renderBesideCallout({});

    fireEvent.keyDown(sidebar.anchor, { key: "Escape" });

    expect(sidebar.onPageKey).not.toHaveBeenCalled();
    expect(sidebar.closeCallout).toHaveBeenCalledOnce();
    expect(sidebar.dismissSidebar).toHaveBeenCalledOnce();
  });

  it("leaves a sidebar that covers nothing open", () => {
    const sidebar = renderBesideCallout({ sidebarCovers: false });

    fireEvent.keyDown(sidebar.anchor, { key: "Escape" });

    expect(sidebar.closeCallout).toHaveBeenCalledOnce();
    expect(sidebar.dismissSidebar).not.toHaveBeenCalled();
  });

  it("gives the press to a line selection before the sidebar", () => {
    const sidebar = renderBesideCallout({ lineSelected: true });

    fireEvent.keyDown(sidebar.anchor, { key: "Escape" });

    expect(sidebar.dismissSidebar).not.toHaveBeenCalled();
  });

  it("leaves the press to an open callout that holds a control", () => {
    const sidebar = renderBesideCallout({}, true);

    fireEvent.keyDown(sidebar.anchor, { key: "Escape" });

    expect(sidebar.closeCallout).toHaveBeenCalledOnce();
    expect(sidebar.dismissSidebar).not.toHaveBeenCalled();
  });

  it("closes the sidebar once, not twice, with no tooltip open", () => {
    const dismissSidebar = vi.fn();
    renderHook(() =>
      useKeyboardShortcuts(options({ sidebarCovers: true, dismissSidebar })),
    );

    window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));

    expect(dismissSidebar).toHaveBeenCalledOnce();
  });
});
