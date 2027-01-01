import { createStore, type StoreApi } from "zustand/vanilla";

import { useKeyedStore } from "@web/hooks/useKeyedStore";
import type { ViewParam } from "../../../model/comparison/compare-state";
import type { BriefViewModel } from "../../../model/utils/view-model";
import { MarkReadyFlowKinds, type MarkReadyFlow } from "./types";
import {
  advanceMarkReadyFlowBatch,
  closeChunksForPhone,
  closeMarkReadyFlow,
  dropOpenedChunks,
  dropSetMembers,
  isCurrentMarkReadyBatch,
  isReaderClosedChunk,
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
  /** Chunks the page closed, not the reader, to keep a phone's page short or to spare it a large diff: a jump to one opens it unless it is marked Viewed. */
  pageClosedChunks: ReadonlySet<string>;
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
  updateOpenChunks: (
    update: (current: ReadonlySet<string>) => ReadonlySet<string>,
  ) => void;
  /** The reader closes these chunks, so a jump to one leaves it closed. */
  closeChunks: (chunkIds: readonly string[]) => void;
  /** The viewport's first read, applied once: a phone closes its chunks, or opens the large ones when the reader shows all code; a wide screen closes large chunks the server rendered open. */
  settlePhoneCode: (onPhone: boolean) => void;
  /** The phone's switch over every chunk, the large ones too; the chunk holding an open composer stays open. */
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
  /** A phone whose reader keeps code closed: those chunks start as their header rows. */
  codeClosed?: boolean;
  /** The reader's stored choice to show all code; a phone opens the large chunks for it at `settlePhoneCode`. */
  codeShown?: boolean;
  /** Server and hydration render: the chunks start open and wait for `settlePhoneCode`. */
  codePending?: boolean;
  /** Server and hydration render for a reader who shows all code: the large chunks start open too and wait for `settlePhoneCode`. */
  largeCodePending?: boolean;
}

export function createBriefViewStore(seed: BriefViewSeed): BriefViewStore {
  let batchToken = 0;
  const startsClosed = seed.codeClosed === true;
  const largeStartOpen = seed.largeCodePending === true;
  const largeChunkIds = seed.largeChunkIds ?? [];
  const everyChunkId = [...seed.openChunkIds, ...largeChunkIds];
  const wideOpenIds = largeStartOpen ? everyChunkId : seed.openChunkIds;
  const wideClosedIds = largeStartOpen ? [] : largeChunkIds;
  let viewportSettled = startsClosed;
  return createStore<BriefViewStoreValue>((set, get) => ({
    shownScopes: new Set(),
    submitOpen: false,
    openChunks: new Set(startsClosed ? [] : wideOpenIds),
    pageClosedChunks: new Set(startsClosed ? everyChunkId : wideClosedIds),
    codePending: seed.codePending === true,
    largeCodePending: largeStartOpen,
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
            pageClosedChunks: dropOpenedChunks(
              state.pageClosedChunks,
              openChunks,
            ),
          };
        });
      },
      closeChunks(chunkIds) {
        set((state) => ({
          openChunks: dropSetMembers(state.openChunks, chunkIds),
          pageClosedChunks: dropSetMembers(state.pageClosedChunks, chunkIds),
        }));
      },
      settlePhoneCode(onPhone) {
        if (viewportSettled) {
          return;
        }
        viewportSettled = true;
        set((state) => {
          if (!onPhone) {
            if (!largeStartOpen) {
              return { codePending: false };
            }
            return {
              largeCodePending: false,
              openChunks: dropSetMembers(state.openChunks, largeChunkIds),
              pageClosedChunks: new Set(largeChunkIds),
            };
          }
          if (seed.codeShown === true) {
            return {
              largeCodePending: false,
              openChunks: new Set([...state.openChunks, ...largeChunkIds]),
              pageClosedChunks: new Set(),
            };
          }
          return {
            codePending: false,
            ...closeChunksForPhone(everyChunkId, undefined),
          };
        });
      },
      setPhoneCodeShown(shown, composerChunkId) {
        set((state) => {
          if (shown) {
            return {
              openChunks: new Set([...state.openChunks, ...everyChunkId]),
              pageClosedChunks: new Set(),
            };
          }
          const composerShows =
            composerChunkId !== undefined &&
            state.openChunks.has(composerChunkId);
          const pageClosableIds = everyChunkId.filter(
            (chunkId) => !isReaderClosedChunk(state, chunkId),
          );
          return closeChunksForPhone(
            pageClosableIds,
            composerShows ? composerChunkId : undefined,
          );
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
  /** The viewport is a phone and its reader keeps code closed. */
  codeClosed: boolean;
  /** The reader's stored choice is to show all code. */
  codeShown: boolean;
  /** The render is the server's or hydration's, which cannot read the viewport. */
  codePending: boolean;
  /** That same render for a reader who shows all code: the large chunks start open. */
  largeCodePending: boolean;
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
      codeClosed: input.codeClosed,
      codeShown: input.codeShown,
      codePending: input.codePending,
      largeCodePending: input.largeCodePending,
    });
  });
}
