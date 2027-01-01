import { useLayoutEffect } from "react";

import {
  getComposerHost,
  useReviewSession,
  type ReviewFlowStore,
} from "@web/features/review/session";
import { useCommittedRef } from "@web/hooks/useCommittedRef";
import { MOBILE_QUERY, useMobileViewport } from "@web/hooks/useMobileViewport";
import type { BriefViewStore } from "../store";

export interface UseViewportCodeInput {
  viewStore: BriefViewStore;
  flowStore: ReviewFlowStore;
}

function holdsFocus(chunkId: string): boolean {
  const card = document.getElementById(chunkId);
  return card?.contains(document.activeElement) === true;
}

/**
 * Keeps the chunks at the screen's defaults: at the viewport's first read,
 * before the page paints, and each time the screen crosses between a phone
 * and a wide one. What the reader set stays, and so does a Viewed chunk's
 * close, the chunk holding focus and the one holding an open composer.
 */
export function useViewportCode({
  viewStore,
  flowStore,
}: UseViewportCodeInput): void {
  const phoneRendered = useMobileViewport();
  const reviewedChunks = useReviewSession((state) => state.reviewedChunks);
  const viewedChunkIds = useCommittedRef(reviewedChunks);

  useLayoutEffect(() => {
    // Hydration's render still says wide, so the first read is the query's own.
    const onPhone = phoneRendered || window.matchMedia(MOBILE_QUERY).matches;
    const composerChunkId = getComposerHost(flowStore.getState().composer);
    viewStore.getState().actions.followViewport({
      onPhone,
      viewedChunkIds: viewedChunkIds.current,
      holdsChunk: (chunkId) =>
        chunkId === composerChunkId || holdsFocus(chunkId),
    });
  }, [flowStore, phoneRendered, viewedChunkIds, viewStore]);
}
