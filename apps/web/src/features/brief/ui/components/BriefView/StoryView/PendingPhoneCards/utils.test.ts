import { describe, expect, it } from "vitest";

import { LARGE_CHUNK_CHANGED_LINES } from "../../consts";
import {
  DESKTOP_CARD_METRICS,
  estimateChunkCardHeight,
  LANDSCAPE_CARD_METRICS,
  LARGE_CHUNK_NOTICE_PX,
  PHONE_CARD_METRICS,
  type ChunkCardMetrics,
} from "../../reading/chunk-height-model";
import { SSR_VIEWPORT_RECT } from "../../reading/useGroupWindow";
import { planPendingLargeTrack, planPendingPhoneCards } from "./utils";

const SMALL_CHUNK = { loc: { added: 10, deleted: 0 } };
const LARGE_CHUNK = {
  loc: { added: LARGE_CHUNK_CHANGED_LINES + 1, deleted: 0 },
};
const CLOSED_PX = PHONE_CARD_METRICS.collapsedPx;
const SERVER_WINDOW_SIZE = 2;
const SHORT_GROUP_SIZE = 8;
const FAR_GROUP_SIZE = 5;
const SPAN_PX = SSR_VIEWPORT_RECT.height * 3;
/** Closed cards that start within the span: more than the server's window and its overscan hold. */
const CARDS_IN_SPAN = Math.ceil(SPAN_PX / CLOSED_PX);
const CARDS_PAST_SPAN = 20;

function makeChunks(count: number) {
  return Array.from({ length: count }, () => SMALL_CHUNK);
}

function listIndexes(from: number, until: number): number[] {
  return Array.from({ length: until - from }, (_, offset) => from + offset);
}

describe("planPendingPhoneCards", () => {
  it("shows every chunk the server left out when all fit the screens", () => {
    const plan = planPendingPhoneCards({
      chunks: makeChunks(SHORT_GROUP_SIZE),
      firstUnmounted: SERVER_WINDOW_SIZE,
      near: true,
    });

    expect(plan.cardIndexes).toEqual(
      listIndexes(SERVER_WINDOW_SIZE, SHORT_GROUP_SIZE),
    );
    expect(plan.trackPx).toBe(0);
    expect(plan.landscapeTrackPx).toBe(0);
  });

  it("stops the cards at the screens' end and tracks the rest", () => {
    const plan = planPendingPhoneCards({
      chunks: makeChunks(CARDS_IN_SPAN + CARDS_PAST_SPAN),
      firstUnmounted: SERVER_WINDOW_SIZE,
      near: true,
    });

    expect(plan.cardIndexes).toEqual(
      listIndexes(SERVER_WINDOW_SIZE, CARDS_IN_SPAN),
    );
    expect(plan.trackPx).toBe(CARDS_PAST_SPAN * CLOSED_PX);
    expect(plan.landscapeTrackPx).toBe(
      CARDS_PAST_SPAN * LANDSCAPE_CARD_METRICS.collapsedPx,
    );
  });

  it("gives a far group no cards and a track for every chunk", () => {
    const plan = planPendingPhoneCards({
      chunks: makeChunks(FAR_GROUP_SIZE),
      firstUnmounted: 0,
      near: false,
    });

    expect(plan.cardIndexes).toEqual([]);
    expect(plan.trackPx).toBe(FAR_GROUP_SIZE * CLOSED_PX);
  });

  it("sizes a large chunk's track with its notice", () => {
    const plan = planPendingPhoneCards({
      chunks: [SMALL_CHUNK, LARGE_CHUNK],
      firstUnmounted: 0,
      near: false,
    });

    expect(plan.trackPx).toBe(2 * CLOSED_PX + LARGE_CHUNK_NOTICE_PX);
  });
});

describe("planPendingLargeTrack", () => {
  const LARGE_ROW_COUNT = LARGE_CHUNK_CHANGED_LINES + 1;
  /** A large card as the server's tracks hold it: the notice a wide screen shows. */
  const SERVER_NOTICE_PX = estimateChunkCardHeight({
    diffRowCount: LARGE_ROW_COUNT,
    open: false,
    large: true,
    metrics: DESKTOP_CARD_METRICS,
  });

  function estimateOpenLarge(metrics: ChunkCardMetrics): number {
    return estimateChunkCardHeight({
      diffRowCount: LARGE_ROW_COUNT,
      open: true,
      large: true,
      metrics,
    });
  }

  function planLargeTrack(firstUnmounted: number) {
    return planPendingLargeTrack({
      chunks: [SMALL_CHUNK, SMALL_CHUNK, LARGE_CHUNK, SMALL_CHUNK],
      firstUnmounted,
      estimateServerCard: () => SERVER_NOTICE_PX,
      estimateOpenCard: (_index, metrics) => estimateOpenLarge(metrics),
    });
  }

  it("keeps what follows an unmounted large card where hydration puts it", () => {
    const track = planLargeTrack(SERVER_WINDOW_SIZE);
    const uprightBefore = SERVER_NOTICE_PX + track.trackPx;
    const sidewaysBefore = SERVER_NOTICE_PX + track.landscapeTrackPx;

    expect(uprightBefore).toBe(estimateOpenLarge(PHONE_CARD_METRICS));
    expect(sidewaysBefore).toBe(estimateOpenLarge(LANDSCAPE_CARD_METRICS));
  });

  it("adds nothing for a large card the server mounted", () => {
    const pastLargeCard = 3;

    expect(planLargeTrack(pastLargeCard)).toEqual({
      trackPx: 0,
      landscapeTrackPx: 0,
    });
  });
});
