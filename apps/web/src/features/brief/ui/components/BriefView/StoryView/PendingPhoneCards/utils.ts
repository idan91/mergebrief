import type { BriefChunk } from "../../../../../model/types";
import {
  estimateChunkCardHeight,
  LANDSCAPE_CARD_METRICS,
  PHONE_CARD_METRICS,
  type ChunkCardMetrics,
} from "../../reading/chunk-height-model";
import { SSR_VIEWPORT_RECT } from "../../reading/useGroupWindow";
import { isLargeChunk } from "../../utils";

/** The server's screen and the two past it that the windowed list also mounts. */
const PENDING_PHONE_SCREENS = 3;
const PENDING_PHONE_SPAN_PX = SSR_VIEWPORT_RECT.height * PENDING_PHONE_SCREENS;

export interface PendingPhonePlanInput {
  chunks: readonly Pick<BriefChunk, "loc">[];
  /** The first list index the server's window left out. */
  firstUnmounted: number;
  /** The group is near the top of the page, where the server mounts cards. */
  near: boolean;
}

/** What a phone shows below the server's window before the viewport is read. */
export interface PendingPhonePlan {
  /** List indexes of the cards it shows closed there. */
  cardIndexes: number[];
  /** The height standing in for every chunk after those, upright and sideways. */
  trackPx: number;
  landscapeTrackPx: number;
}

function estimateClosedHeight(
  chunk: Pick<BriefChunk, "loc">,
  metrics: ChunkCardMetrics,
): number {
  return estimateChunkCardHeight({
    diffRowCount: 0,
    open: false,
    large: isLargeChunk(chunk),
    metrics,
  });
}

/**
 * The server sizes a group's window for open cards. A phone shows every card
 * closed, so its screens hold far more of them: the cards past the server's
 * window that still start within those screens, then one track for the rest.
 */
export function planPendingPhoneCards({
  chunks,
  firstUnmounted,
  near,
}: PendingPhonePlanInput): PendingPhonePlan {
  const plan: PendingPhonePlan = {
    cardIndexes: [],
    trackPx: 0,
    landscapeTrackPx: 0,
  };
  let top = 0;
  for (const [index, chunk] of chunks.entries()) {
    const height = estimateClosedHeight(chunk, PHONE_CARD_METRICS);
    const unmounted = index >= firstUnmounted;
    const startsOnScreens = near && top < PENDING_PHONE_SPAN_PX;
    if (unmounted && startsOnScreens) {
      plan.cardIndexes.push(index);
    } else if (unmounted) {
      plan.trackPx += height;
      plan.landscapeTrackPx += estimateClosedHeight(
        chunk,
        LANDSCAPE_CARD_METRICS,
      );
    }
    top += height;
  }
  return plan;
}
