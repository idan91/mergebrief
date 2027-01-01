import { createStore, type StoreApi } from "zustand/vanilla";

import { useKeyedStore } from "@web/hooks/useKeyedStore";
import type { ViewParam } from "../../../model/comparison/compare-state";
import type { BriefViewModel } from "../../../model/utils/view-model";
import {
  MarkReadyFlowKinds,
  type ChunkViewportDefaults,
  type MarkReadyFlow,
} from "./types";
import {
  addToggledChunks,
  advanceMarkReadyFlowBatch,
  closeMarkReadyFlow,
  dropSetMembers,
  followViewportDefaults,
  isCurrentMarkReadyBatch,
  listInitiallyOpenChunkIds,
  listLargeChunkIds,
  openMarkReadyFlow,
  startMarkReadyFlowBatch,
} from "./utils";

/** The screen state one Brief owns; the next Brief starts from a fresh copy. */
export interface BriefViewState {
  /** Scopes whose pane has rendered; a shown pane stays mounted while hidden. */
  shownScopes: ReadonlySet<ViewParam>;
  submitOpen: boolean;
  openChunks: ReadonlySet<string>;
  /** Chunks whose open or closed state the reader set, on the card or by a jump; every other chunk follows the page's defaults. */
  readerSetChunks: ReadonlySet<string>;
  /** The reader's choice to show all code on a phone. */
  codeShown: boolean;
  /** The server's open chunks are still rendered and the viewport is not read yet; a phone's stylesheet hides their code. */
  codePending: boolean;
  /** The server's large chunks are still rendered open for a reader who shows all code, and the viewport is not read yet; a wide screen's stylesheet shows each as its notice. */
  largeCodePending: boolean;
  focusMode: boolean;
  shortcutsOpen: boolean;
  /** The chunk whose actions sheet is open; the sheet is modal, so one at most. */
  chunkActionsFor: string | undefined;
  markReadyFlow: MarkReadyFlow;
  postDraftsOnReady: boolean;
  /** Each risk attribute chip's next carrying-group position, before the wrap. */
  riskAttrCycle: ReadonlyMap<string, number>;
}

export interface BriefViewActions {
  markScopeShown: (scope: ViewParam) => void;
  setSubmitOpen: (open: boolean) => void;
  /** The reader's own change: every chunk it opens or closes becomes one the reader set. */
  updateOpenChunks: (
    update: (current: ReadonlySet<string>) => ReadonlySet<string>,
  ) => void;
  /** The reader closes these chunks: each is theirs from here, one already closed too, so a phone's jump leaves it closed. */
  closeChunks: (chunkIds: readonly string[]) => void;
  /** Closes an open chunk for its Viewed mark. The page's close, so the chunk follows the page's defaults again. */
  closeMarkedChunk: (chunkId: string) => void;
  /** Puts every chunk the reader has not set at the screen's default: at the viewport's first read and each time it crosses between a phone and a wide screen. */
  followViewport: (defaults: ChunkViewportDefaults) => void;
  /** The phone's switch over every chunk, the large ones too; the chunk holding an open composer stays open, and a chunk the reader closed stays theirs. */
  setPhoneCodeShown: (
    shown: boolean,
    composerChunkId: string | undefined,
  ) => void;
  setFocusMode: (on: boolean) => void;
  setShortcutsOpen: (open: boolean) => void;
  setChunkActionsFor: (chunkId: string | undefined) => void;
  openMarkReadyGate: () => void;
  closeMarkReadyGate: () => void;
  /** Starts the gate's batch; the token it returns, or undefined when none started. */
  startMarkReadyBatch: (total: number) => number | undefined;
  advanceMarkReadyBatch: (token: number, current: number) => void;
  setPostDraftsOnReady: (checked: boolean) => void;
  advanceRiskAttrCycle: (attr: string) => void;
  clearRiskAttrCycle: () => void;
}

export interface BriefViewStoreValue extends BriefViewState {
  actions: BriefViewActions;
}

export type BriefViewStore = StoreApi<BriefViewStoreValue>;

export interface BriefViewSeed {
  /** The chunks a wide screen opens by default: every chunk but the large ones. */
  openChunkIds: readonly string[];
  /** The chunks too large to open by default; a phone that shows all code opens them with the rest. */
  largeChunkIds?: readonly string[];
  focusMode: boolean;
  /** The reader's stored choice to show all code on a phone. */
  codeShown?: boolean;
  /** The screen is a phone. */
  onPhone?: boolean;
  /** Server and hydration render, which cannot read the viewport: the chunks start as a wide screen has them, the large ones open too for a reader who shows all code, and wait for `followViewport`. */
  viewportPending?: boolean;
}

export function createBriefViewStore(seed: BriefViewSeed): BriefViewStore {
  let batchToken = 0;
  const largeChunkIds = new Set(seed.largeChunkIds);
  const everyChunkId = [...seed.openChunkIds, ...largeChunkIds];
  const viewportPending = seed.viewportPending === true;
  const codeShown = seed.codeShown === true;
  const startsOnPhone = seed.onPhone === true && !viewportPending;
  const startsClosed = startsOnPhone && !codeShown;
  const largeStartOpen = codeShown && (startsOnPhone || viewportPending);
  const wideOpenIds = largeStartOpen ? everyChunkId : seed.openChunkIds;
  return createStore<BriefViewStoreValue>((set, get) => ({
    shownScopes: new Set(),
    submitOpen: false,
    openChunks: new Set(startsClosed ? [] : wideOpenIds),
    readerSetChunks: new Set(),
    codeShown,
    codePending: viewportPending && !codeShown,
    largeCodePending: viewportPending && codeShown,
    focusMode: seed.focusMode,
    shortcutsOpen: false,
    chunkActionsFor: undefined,
    markReadyFlow: { kind: MarkReadyFlowKinds.CLOSED },
    postDraftsOnReady: false,
    riskAttrCycle: new Map(),
    actions: {
      markScopeShown(scope) {
        set((state) => {
          const focusMode = scope === "full" && state.focusMode;
          if (state.shownScopes.has(scope)) {
            return focusMode === state.focusMode ? state : { focusMode };
          }
          return {
            focusMode,
            shownScopes: new Set(state.shownScopes).add(scope),
          };
        });
      },
      setSubmitOpen(open) {
        set({ submitOpen: open });
      },
      updateOpenChunks(update) {
        set((state) => {
          const openChunks = update(state.openChunks);
          return {
            openChunks,
            readerSetChunks: addToggledChunks(
              state.readerSetChunks,
              state.openChunks,
              openChunks,
            ),
          };
        });
      },
      closeChunks(chunkIds) {
        set((state) => ({
          openChunks: dropSetMembers(state.openChunks, chunkIds),
          readerSetChunks: new Set([...state.readerSetChunks, ...chunkIds]),
        }));
      },
      closeMarkedChunk(chunkId) {
        set((state) => {
          if (!state.openChunks.has(chunkId)) {
            return state;
          }
          return {
            openChunks: dropSetMembers(state.openChunks, [chunkId]),
            readerSetChunks: dropSetMembers(state.readerSetChunks, [chunkId]),
          };
        });
      },
      followViewport(defaults) {
        set((state) => ({
          codePending: false,
          largeCodePending: false,
          openChunks: followViewportDefaults(
            {
              chunkIds: everyChunkId,
              largeChunkIds,
              openChunks: state.openChunks,
              readerSetChunks: state.readerSetChunks,
              codeShown: state.codeShown,
            },
            defaults,
          ),
        }));
      },
      setPhoneCodeShown(shown, composerChunkId) {
        set((state) => {
          if (shown) {
            return {
              codeShown: true,
              openChunks: new Set(everyChunkId),
              readerSetChunks: new Set(),
            };
          }
          const composerShows =
            composerChunkId !== undefined &&
            state.openChunks.has(composerChunkId);
          const readerClosedIds = everyChunkId.filter(
            (chunkId) =>
              state.readerSetChunks.has(chunkId) &&
              !state.openChunks.has(chunkId),
          );
          return {
            codeShown: false,
            openChunks: new Set(composerShows ? [composerChunkId] : []),
            readerSetChunks: new Set(readerClosedIds),
          };
        });
      },
      setFocusMode(on) {
        set({ focusMode: on });
      },
      setShortcutsOpen(open) {
        set({ shortcutsOpen: open });
      },
      setChunkActionsFor(chunkId) {
        set({ chunkActionsFor: chunkId });
      },
      openMarkReadyGate() {
        set((state) => ({
          markReadyFlow: openMarkReadyFlow(state.markReadyFlow),
        }));
      },
      closeMarkReadyGate() {
        set((state) => ({
          markReadyFlow: closeMarkReadyFlow(state.markReadyFlow),
        }));
      },
      startMarkReadyBatch(total) {
        batchToken += 1;
        const token = batchToken;
        const next = startMarkReadyFlowBatch(get().markReadyFlow, token, total);
        if (!isCurrentMarkReadyBatch(next, token)) {
          return undefined;
        }
        set({ markReadyFlow: next });
        return token;
      },
      advanceMarkReadyBatch(token, current) {
        set((state) => ({
          markReadyFlow: advanceMarkReadyFlowBatch(
            state.markReadyFlow,
            token,
            current,
          ),
        }));
      },
      setPostDraftsOnReady(checked) {
        set({ postDraftsOnReady: checked });
      },
      advanceRiskAttrCycle(attr) {
        set((state) => {
          const position = state.riskAttrCycle.get(attr) ?? 0;
          return {
            riskAttrCycle: new Map(state.riskAttrCycle).set(attr, position + 1),
          };
        });
      },
      clearRiskAttrCycle() {
        set((state) =>
          state.riskAttrCycle.size === 0 ? state : { riskAttrCycle: new Map() },
        );
      },
    },
  }));
}

export interface BriefViewStoreInput {
  model: BriefViewModel;
  /** Applies to the Brief the screen mounts with; a switch starts outside Focus mode. */
  initialFocusMode: boolean;
  /** The reader's stored choice is to show all code. */
  codeShown: boolean;
  /** The screen is a phone; false in a render that cannot read it. */
  onPhone: boolean;
  /** The render is the server's or hydration's, which cannot read the viewport. */
  viewportPending: boolean;
}

/**
 * One store per Brief, swapped like the reading-position store: a
 * switch without remount gets a fresh store, never a render-phase reset of
 * the old one, so the old Brief's open overlays never paint on the new one.
 */
export function useCreateBriefViewStore(
  briefId: string,
  input: BriefViewStoreInput,
): BriefViewStore {
  return useKeyedStore(briefId, (mounting) => {
    const chunks = input.model.groups.flatMap((group) => group.chunks);
    return createBriefViewStore({
      openChunkIds: listInitiallyOpenChunkIds(input.model.groups),
      largeChunkIds: [...listLargeChunkIds(chunks)],
      focusMode: mounting && input.initialFocusMode,
      codeShown: input.codeShown,
      onPhone: input.onPhone,
      viewportPending: input.viewportPending,
    });
  });
}
