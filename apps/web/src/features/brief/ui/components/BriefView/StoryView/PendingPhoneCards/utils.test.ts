import { describe, expect, it } from "vitest";

import { DiffViews } from "@web/components/DiffRows/types";
import { makeWrappingChunkCounts } from "../../../../../test-utils/fixtures";
import { LARGE_CHUNK_CHANGED_LINES } from "../../consts";
import {
  DESKTOP_CARD_METRICS,
  DESKTOP_WRAP_COLUMNS,
  derivePhoneWrapColumns,
  DIFF_ROW_HEIGHT_PX,
  estimateChunkCardHeight,
  estimateReservedChunkCardHeight,
  LANDSCAPE_CARD_METRICS,
  LARGE_CHUNK_NOTICE_PX,
  PHONE_CARD_METRICS,
  PHONE_HEAD_EXTRA_PX,
} from "../../reading/chunk-height-model";
import { SSR_VIEWPORT_RECT } from "../../reading/useGroupWindow";
import {
  planPendingOpenTrack,
  planPendingPhoneCards,
  SIDEWAYS_PHONE_GEOMETRY,
  UPRIGHT_PHONE_GEOMETRY,
  type PendingPhoneGeometry,
} from "./utils";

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

describe("the phone the pending track is sized for", () => {
  it("wraps upright where a 390px phone wraps, and draws unified", () => {
    expect(UPRIGHT_PHONE_GEOMETRY).toEqual({
      metrics: PHONE_CARD_METRICS,
      wrapColumns: derivePhoneWrapColumns({ widthPx: 390, cardBleeds: true }),
      splitFits: false,
    });
  });

  it("wraps sideways where that phone wraps at 844px, with room to split", () => {
    expect(SIDEWAYS_PHONE_GEOMETRY).toEqual({
      metrics: LANDSCAPE_CARD_METRICS,
      wrapColumns: derivePhoneWrapColumns({ widthPx: 844, cardBleeds: false }),
      splitFits: true,
    });
  });
});

describe("planPendingOpenTrack", () => {
  const SMALL_ROW_COUNT = 10;
  const LARGE_ROW_COUNT = LARGE_CHUNK_CHANGED_LINES + 1;
  const CHUNKS = [SMALL_CHUNK, SMALL_CHUNK, LARGE_CHUNK, SMALL_CHUNK];
  const LARGE_INDEX = 2;

  function countRows(index: number): number {
    return index === LARGE_INDEX ? LARGE_ROW_COUNT : SMALL_ROW_COUNT;
  }

  /** A card as the server's tracks hold it: open in the desktop's metrics, a large one as its notice. */
  function estimateServerCard(index: number): number {
    const large = index === LARGE_INDEX;
    return estimateChunkCardHeight({
      diffRowCount: countRows(index),
      open: !large,
      large,
      metrics: DESKTOP_CARD_METRICS,
    });
  }

  function estimateOpenCard(
    index: number,
    geometry: PendingPhoneGeometry,
  ): number {
    return estimateChunkCardHeight({
      diffRowCount: countRows(index),
      open: true,
      large: index === LARGE_INDEX,
      metrics: geometry.metrics,
    });
  }

  function sumCards(
    indexes: readonly number[],
    estimateCard: (index: number) => number,
  ): number {
    return indexes.reduce((total, index) => total + estimateCard(index), 0);
  }

  function planTrack(firstUnmounted: number) {
    return planPendingOpenTrack({
      chunks: CHUNKS,
      firstUnmounted,
      estimateServerCard,
      estimateOpenCard,
    });
  }

  it("keeps what follows the unmounted cards where hydration puts it", () => {
    const unmounted = listIndexes(SERVER_WINDOW_SIZE, CHUNKS.length);
    const serverPx = sumCards(unmounted, estimateServerCard);

    const track = planTrack(SERVER_WINDOW_SIZE);

    expect(serverPx + track.trackPx).toBe(
      sumCards(unmounted, (index) =>
        estimateOpenCard(index, UPRIGHT_PHONE_GEOMETRY),
      ),
    );
    expect(serverPx + track.landscapeTrackPx).toBe(
      sumCards(unmounted, (index) =>
        estimateOpenCard(index, SIDEWAYS_PHONE_GEOMETRY),
      ),
    );
  });

  it("adds an ordinary card's taller phone head, and nothing sideways", () => {
    const pastLargeCard = LARGE_INDEX + 1;

    expect(planTrack(pastLargeCard)).toEqual({
      trackPx: PHONE_HEAD_EXTRA_PX,
      landscapeTrackPx: 0,
    });
  });

  it("adds nothing for the cards the server mounted", () => {
    expect(planTrack(CHUNKS.length)).toEqual({
      trackPx: 0,
      landscapeTrackPx: 0,
    });
  });

  it("adds the lines a stored chunk's rows wrap into on a phone", () => {
    const wrappingRowCount = 50;
    const card = {
      counts: makeWrappingChunkCounts(wrappingRowCount),
      view: DiffViews.UNIFIED,
      open: true,
    };
    const serverPx = estimateReservedChunkCardHeight({
      ...card,
      metrics: DESKTOP_CARD_METRICS,
      wrapColumns: DESKTOP_WRAP_COLUMNS,
    });

    const track = planPendingOpenTrack({
      chunks: [SMALL_CHUNK],
      firstUnmounted: 0,
      estimateServerCard: () => serverPx,
      estimateOpenCard: (_index, geometry) =>
        estimateReservedChunkCardHeight({
          ...card,
          metrics: geometry.metrics,
          wrapColumns: geometry.wrapColumns,
        }),
    });

    expect(track.trackPx).toBe(
      wrappingRowCount * DIFF_ROW_HEIGHT_PX + PHONE_HEAD_EXTRA_PX,
    );
  });
});
