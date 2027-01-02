import { describe, expect, it } from "vitest";

import {
  resolveShortcut,
  type ShortcutEvent,
  type ShortcutState,
} from "./useKeyboardShortcuts";

function key(k: string, over: Partial<ShortcutEvent> = {}): ShortcutEvent {
  return {
    key: k,
    metaKey: false,
    ctrlKey: false,
    altKey: false,
    shiftKey: false,
    isTyping: false,
    ...over,
  };
}

function state(over: Partial<ShortcutState> = {}): ShortcutState {
  return {
    chunkIds: ["a", "b", "c"],
    groupBoundaries: [],
    activeChunkId: "b",
    disabled: false,
    sheetOpen: false,
    focusModeActive: false,
    viewedAvailable: true,
    lineSelected: false,
    reanchorArmed: false,
    focusPanelOpen: false,
    sidebarCovers: false,
    ...over,
  };
}

// Three groups over five chunks, in Reading order: [a, b] [c, d] [e].
function groupedState(over: Partial<ShortcutState> = {}): ShortcutState {
  return state({
    chunkIds: ["a", "b", "c", "d", "e"],
    groupBoundaries: [0, 2, 4],
    ...over,
  });
}

describe("resolveShortcut", () => {
  it("only S fires while the sidebar sheet is open", () => {
    const open = state({ sheetOpen: true, activeChunkId: "a" });
    expect(resolveShortcut(key("s"), open)).toEqual({
      type: "toggleSidebar",
    });
    for (const k of ["j", "k", "z", "c", "d", "?"]) {
      expect(resolveShortcut(key(k), open)).toBeNull();
    }
    expect(resolveShortcut(key("J", { shiftKey: true }), open)).toBeNull();
  });

  it("s toggles the sidebar", () => {
    expect(resolveShortcut(key("s"), state())).toEqual({
      type: "toggleSidebar",
    });
  });

  it("shift+S is not a sidebar toggle", () => {
    expect(resolveShortcut(key("S", { shiftKey: true }), state())).toBeNull();
  });

  it("j advances to the next chunk", () => {
    expect(resolveShortcut(key("j"), state({ activeChunkId: "a" }))).toEqual({
      type: "jump",
      chunkId: "b",
    });
  });

  it("k retreats to the previous chunk", () => {
    expect(resolveShortcut(key("k"), state({ activeChunkId: "c" }))).toEqual({
      type: "jump",
      chunkId: "b",
    });
  });

  it("j with no active chunk starts at the first", () => {
    expect(resolveShortcut(key("j"), state({ activeChunkId: null }))).toEqual({
      type: "jump",
      chunkId: "a",
    });
  });

  it("j clamps at the last chunk", () => {
    expect(resolveShortcut(key("j"), state({ activeChunkId: "c" }))).toBeNull();
  });

  it("k clamps at the first chunk", () => {
    expect(resolveShortcut(key("k"), state({ activeChunkId: "a" }))).toBeNull();
  });

  it("j with no chunks does nothing", () => {
    expect(resolveShortcut(key("j"), state({ chunkIds: [] }))).toBeNull();
  });

  it("z toggles focus mode", () => {
    expect(resolveShortcut(key("z"), state())).toEqual({ type: "toggleFocus" });
  });

  it("accepts uppercase reading shortcuts from shifted or caps-lock keys", () => {
    expect(resolveShortcut(key("J"), state({ activeChunkId: "a" }))).toEqual({
      type: "jump",
      chunkId: "b",
    });
    expect(resolveShortcut(key("K"), state({ activeChunkId: "c" }))).toEqual({
      type: "jump",
      chunkId: "b",
    });
    expect(resolveShortcut(key("Z"), state())).toEqual({ type: "toggleFocus" });
  });

  it("v marks the active chunk viewed in focus mode", () => {
    expect(resolveShortcut(key("v"), state({ focusModeActive: true }))).toEqual(
      { type: "markViewed", chunkId: "b" },
    );
  });

  it("V marks nothing in Changes scope, where cards are not chunks", () => {
    expect(
      resolveShortcut(
        key("v"),
        state({ focusModeActive: true, viewedAvailable: false }),
      ),
    ).toBeNull();
  });

  it("v is inert outside focus mode and with no active chunk", () => {
    expect(resolveShortcut(key("v"), state())).toBeNull();
    expect(
      resolveShortcut(
        key("v"),
        state({ focusModeActive: true, activeChunkId: null }),
      ),
    ).toBeNull();
  });

  it("? toggles the help modal", () => {
    expect(resolveShortcut(key("?"), state())).toEqual({ type: "toggleHelp" });
  });

  it("Escape is ignored while an overlay is open", () => {
    expect(
      resolveShortcut(
        key("Escape"),
        state({ focusModeActive: true, disabled: true }),
      ),
    ).toBeNull();
  });

  it("Escape clears a line selection before it leaves focus mode", () => {
    expect(
      resolveShortcut(
        key("Escape"),
        state({ focusModeActive: true, lineSelected: true }),
      ),
    ).toEqual({ type: "clearLineSelection" });
    expect(
      resolveShortcut(key("Escape"), state({ lineSelected: true })),
    ).toEqual({ type: "clearLineSelection" });
  });

  it("Escape disarms re-anchoring before any other claim on the key", () => {
    expect(
      resolveShortcut(
        key("Escape"),
        state({
          reanchorArmed: true,
          lineSelected: true,
          focusModeActive: true,
        }),
      ),
    ).toEqual({ type: "cancelReanchor" });
    expect(
      resolveShortcut(
        key("Escape"),
        state({ reanchorArmed: true, disabled: true }),
      ),
    ).toBeNull();
  });

  it("Escape does nothing when focus mode is not active", () => {
    expect(resolveShortcut(key("Escape"), state())).toBeNull();
  });

  it("stands down entirely while disabled", () => {
    expect(resolveShortcut(key("j"), state({ disabled: true }))).toBeNull();
    expect(resolveShortcut(key("z"), state({ disabled: true }))).toBeNull();
    expect(resolveShortcut(key("?"), state({ disabled: true }))).toBeNull();
  });

  it("ignores keys while typing in an input", () => {
    expect(resolveShortcut(key("j", { isTyping: true }), state())).toBeNull();
  });

  it("ignores chords so it never steals browser/OS shortcuts", () => {
    expect(resolveShortcut(key("j", { metaKey: true }), state())).toBeNull();
    expect(resolveShortcut(key("j", { ctrlKey: true }), state())).toBeNull();
    expect(resolveShortcut(key("z", { altKey: true }), state())).toBeNull();
  });

  it("ignores unmapped keys", () => {
    expect(resolveShortcut(key("x"), state())).toBeNull();
  });

  it("Shift+J jumps to the next group's first chunk in Reading order", () => {
    expect(
      resolveShortcut(
        key("j", { shiftKey: true }),
        groupedState({ activeChunkId: "a" }),
      ),
    ).toEqual({ type: "jump", chunkId: "c" });
  });

  it("Shift+K jumps to the previous group's first chunk in Reading order", () => {
    expect(
      resolveShortcut(
        key("k", { shiftKey: true }),
        groupedState({ activeChunkId: "d" }),
      ),
    ).toEqual({ type: "jump", chunkId: "a" });
  });

  it("Shift+J from mid group jumps forward, not to its own start", () => {
    expect(
      resolveShortcut(
        key("j", { shiftKey: true }),
        groupedState({ activeChunkId: "d" }),
      ),
    ).toEqual({ type: "jump", chunkId: "e" });
  });

  it("Shift+J clamps at the last group", () => {
    expect(
      resolveShortcut(
        key("j", { shiftKey: true }),
        groupedState({ activeChunkId: "e" }),
      ),
    ).toBeNull();
  });

  it("Shift+K clamps at the first group", () => {
    expect(
      resolveShortcut(
        key("k", { shiftKey: true }),
        groupedState({ activeChunkId: "a" }),
      ),
    ).toBeNull();
  });

  it("Shift+J with no active chunk starts at the first group", () => {
    expect(
      resolveShortcut(
        key("j", { shiftKey: true }),
        groupedState({ activeChunkId: null }),
      ),
    ).toEqual({ type: "jump", chunkId: "a" });
  });

  it("Shift+J does nothing without group boundaries", () => {
    expect(resolveShortcut(key("j", { shiftKey: true }), state())).toBeNull();
  });

  it("plain J/K stay unaffected by group boundaries", () => {
    expect(
      resolveShortcut(key("j"), groupedState({ activeChunkId: "a" })),
    ).toEqual({ type: "jump", chunkId: "b" });
    expect(
      resolveShortcut(key("k"), groupedState({ activeChunkId: "d" })),
    ).toEqual({ type: "jump", chunkId: "c" });
  });
});

describe("conversation shortcut", () => {
  const shortcutState = {
    chunkIds: ["c1"],
    groupBoundaries: [0],
    activeChunkId: null,
    disabled: false,
    sheetOpen: false,
    focusModeActive: false,
    viewedAvailable: true,
    lineSelected: false,
    reanchorArmed: false,
    focusPanelOpen: false,
    sidebarCovers: false,
  };

  it("maps C to jump-to-conversation", () => {
    expect(
      resolveShortcut(
        {
          key: "c",
          metaKey: false,
          ctrlKey: false,
          altKey: false,
          shiftKey: false,
          isTyping: false,
        },
        shortcutState,
      ),
    ).toEqual({ type: "jumpToConversation" });
  });
});

describe("resolveShortcut for a sidebar lying on the story", () => {
  const covered = (over: Partial<ShortcutState> = {}) =>
    state({ sidebarCovers: true, ...over });

  it("Escape closes it once nothing else wants the key", () => {
    expect(resolveShortcut(key("Escape"), covered())).toEqual({
      type: "dismissSidebar",
    });
  });

  it("Escape typed in a field is left to the field", () => {
    expect(
      resolveShortcut(key("Escape", { isTyping: true }), covered()),
    ).toBeNull();
  });

  it("Escape goes to a line selection and a carried draft first", () => {
    expect(
      resolveShortcut(key("Escape"), covered({ lineSelected: true })),
    ).toEqual({ type: "clearLineSelection" });
    expect(
      resolveShortcut(key("Escape"), covered({ reanchorArmed: true })),
    ).toEqual({ type: "cancelReanchor" });
  });

  it("Escape goes to focus mode first", () => {
    expect(
      resolveShortcut(key("Escape"), covered({ focusModeActive: true })),
    ).toEqual({ type: "toggleFocus" });
  });

  it("Escape is ignored while a dialog has the page", () => {
    expect(
      resolveShortcut(key("Escape"), covered({ disabled: true })),
    ).toBeNull();
  });
});

describe("resolveShortcut for the diff view", () => {
  it("d asks for the other diff view", () => {
    expect(resolveShortcut(key("d"), state())).toEqual({
      type: "toggleDiffView",
    });
  });
});

describe("resolveShortcut for the focus panel", () => {
  const focused = (over: Partial<ShortcutState> = {}) =>
    state({ focusModeActive: true, ...over });

  it("s toggles the focus panel in focus mode", () => {
    expect(resolveShortcut(key("s"), focused())).toEqual({
      type: "toggleFocusPanel",
    });
  });

  it("Escape closes an open panel before it leaves focus mode", () => {
    expect(
      resolveShortcut(key("Escape"), focused({ focusPanelOpen: true })),
    ).toEqual({ type: "closeFocusPanel" });
    expect(
      resolveShortcut(key("Escape"), focused({ focusPanelOpen: false })),
    ).toEqual({ type: "toggleFocus" });
  });

  it("Escape clears a line selection before it closes the panel", () => {
    expect(
      resolveShortcut(
        key("Escape"),
        focused({ focusPanelOpen: true, lineSelected: true }),
      ),
    ).toEqual({ type: "clearLineSelection" });
  });

  it("Escape disarms re-anchoring before it closes the panel", () => {
    expect(
      resolveShortcut(
        key("Escape"),
        focused({ focusPanelOpen: true, reanchorArmed: true }),
      ),
    ).toEqual({ type: "cancelReanchor" });
  });

  it("an open panel means nothing to Escape outside focus mode", () => {
    expect(
      resolveShortcut(key("Escape"), state({ focusPanelOpen: true })),
    ).toBeNull();
  });
});
