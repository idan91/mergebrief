import { useCallback, useMemo, useRef } from "react";

import { useCreateExpansionStore } from "../../../../model/expansion/useExpansion";
import type { ExpansionSource } from "../../../../model/expansion/useExpansionSource";
import { useRevisionNavigation } from "../../../hooks/useRevisionNavigation";
import { ScrollPlacements } from "../scroll-to-target/engine/types";
import { ScrollHistories } from "../scroll-to-target/types";
import type { ReadingState, UseReadingInput } from "../types";
import { createChunkWindowRegistry } from "./chunk-windows";
import { useCreateReadingPositionStore } from "./reading-position";
import { scrollPageToTop } from "./scroll-to-top";
import { usePhoneCode } from "./usePhoneCode";
import { useReadingSession } from "./useReadingSession";

export function useReading({
  props,
  overlay,
  ownDraftActive,
}: UseReadingInput): ReadingState {
  const { reading, address, pr } = props;
  const { brief, briefId, fileRows, model, repoConfig } = reading;
  const repoId = pr?.repoId;

  const chunkWindowsRef = useRef(createChunkWindowRegistry());
  const readingPosition = useCreateReadingPositionStore(briefId);
  const expansion = useCreateExpansionStore(briefId);
  const compareViewFull = overlay.compareState.view === "full";
  const initialFocusMode =
    compareViewFull &&
    address.searchParams.focus === true &&
    model.chunkToGroup.size > 0;
  const { viewStore, codeSwitch } = usePhoneCode({
    briefId,
    model,
    initialFocusMode,
  });
  const session = useReadingSession({
    brief,
    briefId,
    fileRows,
    compareViewFull,
    model,
    ownDraftActive,
    repoConfig,
    chunkWindows: chunkWindowsRef.current,
    exitChangesScope: address.exitChangesScope,
    position: readingPosition,
    viewStore,
  });

  // A chunk jump from a group's own controls puts the card's head under the
  // pinned stack, where the conversation's card scroll rests too. Keyed on
  // the stable jump, not the session object, so the memoized group cards
  // that take it keep their boundary.
  const sessionJumpToChunk = session.jumpToChunk;
  const jumpToChunkUnderStack = useCallback(
    (chunkId: string, behavior?: ScrollBehavior) =>
      sessionJumpToChunk(chunkId, behavior, ScrollPlacements.UNDER_STACK),
    [sessionJumpToChunk],
  );
  const jumpToChunkFromSidebar = useCallback(
    (chunkId: string, focus: boolean) =>
      sessionJumpToChunk(
        chunkId,
        "smooth",
        ScrollPlacements.UNDER_STACK,
        compareViewFull ? ScrollHistories.NONE : ScrollHistories.PUSH,
        focus,
      ),
    [compareViewFull, sessionJumpToChunk],
  );
  // Hunk-edge expansion reads the file at the head sha through the pull's
  // API route; the local path has no route, so its edges stay folded.
  const expansionSource = useMemo((): ExpansionSource | undefined => {
    if (repoId === undefined) {
      return undefined;
    }
    return { repoId, prNumber: brief.pr.number, ref: brief.pr.sha };
  }, [repoId, brief.pr.number, brief.pr.sha]);
  const revisionNav = useRevisionNavigation({
    chunks: session.readingOrderedChunks,
    marks: overlay.comparison.marks,
    getActiveChunkId: () => readingPosition.getState().activeChunkId,
    scrollToTarget: session.scrollToTarget,
  });

  const scrollToTop = useCallback(() => {
    scrollPageToTop(chunkWindowsRef.current);
  }, []);

  return {
    chunkWindowsRef,
    scrollToTop,
    readingPosition,
    expansion,
    viewStore,
    codeSwitch,
    session,
    jumpToChunkUnderStack,
    jumpToChunkFromSidebar,
    expansionSource,
    revisionNav,
  };
}
