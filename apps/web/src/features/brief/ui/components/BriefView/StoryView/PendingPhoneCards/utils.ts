import { SMALL_MOBILE_BREAKPOINT_PX } from "@web/hooks/useMobileViewport";
import type { BriefChunk } from "../../../../../model/types";
import {
  derivePhoneCardBox,
  derivePhoneWrapColumns,
  estimateChunkCardHeight,
  LANDSCAPE_CARD_METRICS,
  PHONE_CARD_METRICS,
  type ChunkCardMetrics,
  type PhoneLayout,
  type WrapColumns,
} from "../../reading/chunk-height-model";
import { SSR_VIEWPORT_RECT } from "../../reading/useGroupWindow";
import { isLargeChunk } from "../../utils";
import { SPLIT_MIN_WIDTH_PX } from "../useSplitWidth";

/** The server's screen and the two past it that the windowed list also mounts. */
const PENDING_PHONE_SCREENS = 3;
const PENDING_PHONE_SPAN_PX = SSR_VIEWPORT_RECT.height * PENDING_PHONE_SCREENS;

/** The phone the pending track is sized for while no viewport is read: a 390 by 844 screen. */
const REPRESENTATIVE_PHONE_WIDTH_PX = 390;
const REPRESENTATIVE_PHONE_LENGTH_PX = 844;

/** What sizes an open card on a phone held one way. */
export interface PendingPhoneGeometry {
  metrics: ChunkCardMetrics;
  wrapColumns: WrapColumns;
  /** The chunk list is wide enough for the split view; narrower, every card draws unified. */
  splitFits: boolean;
}

/** A page `widthPx` wide, its bands read off the width the way the client reads them off the viewport. */
function derivePendingPhoneGeometry(
  widthPx: number,
  metrics: ChunkCardMetrics,
): PendingPhoneGeometry {
  const layout: PhoneLayout = {
    widthPx,
    cardBleeds: widthPx < SMALL_MOBILE_BREAKPOINT_PX,
  };
  const { listPx } = derivePhoneCardBox(layout);
  return {
    metrics,
    wrapColumns: derivePhoneWrapColumns(layout),
    splitFits: listPx >= SPLIT_MIN_WIDTH_PX,
  };
}

export const UPRIGHT_PHONE_GEOMETRY: PendingPhoneGeometry =
  derivePendingPhoneGeometry(REPRESENTATIVE_PHONE_WIDTH_PX, PHONE_CARD_METRICS);

export const SIDEWAYS_PHONE_GEOMETRY: PendingPhoneGeometry =
  derivePendingPhoneGeometry(
    REPRESENTATIVE_PHONE_LENGTH_PX,
    LANDSCAPE_CARD_METRICS,
  );

export interface PendingPhonePlanInput {
  chunks: readonly Pick<BriefChunk, "loc">[];
  /** The first list index the server's window left out. */
  firstUnmounted: number;
  /** The group is near the top of the page, where the server mounts cards. */
  near: boolean;
}

/** A phone-only track's height, upright and sideways. */
export interface PendingPhoneTrack {
  trackPx: number;
  landscapeTrackPx: number;
}

/** What a phone shows below the server's window before the viewport is read: the track stands in for every chunk after the cards. */
export interface PendingPhonePlan extends PendingPhoneTrack {
  /** List indexes of the cards it shows closed there. */
  cardIndexes: number[];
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

export interface PendingOpenTrackInput {
  chunks: readonly Pick<BriefChunk, "loc">[];
  /** The first list index the server's window left out. */
  firstUnmounted: number;
  /** A card's height by list index as the server's tracks hold it. */
  estimateServerCard: (index: number) => number;
  /** The same card open, as a phone of that geometry sizes it. */
  estimateOpenCard: (index: number, geometry: PendingPhoneGeometry) => number;
}

/**
 * For a reader who shows all code, the server's tracks hold every card as a
 * wide screen sizes it: the desktop's head and wrap columns, and a large card
 * as its notice. A phone opens the large ones and wraps a line sooner, so it
 * adds what the cards the server's window left out stand above those tracks.
 */
export function planPendingOpenTrack({
  chunks,
  firstUnmounted,
  estimateServerCard,
  estimateOpenCard,
}: PendingOpenTrackInput): PendingPhoneTrack {
  let uprightPx = 0;
  let sidewaysPx = 0;
  for (const index of chunks.keys()) {
    if (index >= firstUnmounted) {
      const serverPx = estimateServerCard(index);
      uprightPx += estimateOpenCard(index, UPRIGHT_PHONE_GEOMETRY) - serverPx;
      sidewaysPx += estimateOpenCard(index, SIDEWAYS_PHONE_GEOMETRY) - serverPx;
    }
  }
  return {
    trackPx: Math.max(uprightPx, 0),
    landscapeTrackPx: Math.max(sidewaysPx, 0),
  };
}
