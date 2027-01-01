import type { ReactNode } from "react";
import { useStore } from "zustand";

import type { BriefChunk } from "../../../../../model/types";
import type { ChunkCardMetrics } from "../../reading/chunk-height-model";
import { WINDOW_CARD_STYLE } from "../../reading/window-layout";
import type { BriefViewStore } from "../../store";
import type { PendingPhoneTrackStyle } from "./types";
import {
  planPendingLargeTrack,
  planPendingPhoneCards,
  type PendingPhoneTrack,
} from "./utils";
import styles from "./PendingPhoneCards.module.scss";

export interface PendingPhoneCardsProps {
  viewStore: BriefViewStore;
  chunks: readonly Pick<BriefChunk, "loc">[];
  /** The group's chunk keys by list index. */
  chunkKeys: readonly string[];
  /** The first list index the server's window left out. */
  firstUnmounted: number;
  /** The group is near the top of the page, where the server mounts cards. */
  near: boolean;
  /** The closed card at a list index. */
  buildClosedCard: (index: number) => ReactNode;
  /** A card's height by list index as the server's tracks hold it. */
  estimateServerCard: (index: number) => number;
  /** The same card open, in a phone's metrics. */
  estimateOpenCard: (index: number, metrics: ChunkCardMetrics) => number;
}

function buildTrackStyle(track: PendingPhoneTrack): PendingPhoneTrackStyle {
  return {
    "--pending-track": `${track.trackPx}px`,
    "--pending-track-landscape": `${track.landscapeTrackPx}px`,
  };
}

/**
 * The rest of a group on a phone before the viewport is read: the closed
 * cards and the track that take the place of the server's own tracks, which
 * are sized for open cards. For a reader who shows all code it is one track
 * instead: what a phone's open large cards stand above the notices the
 * server's tracks hold. A wide screen never shows either. It reads the
 * pending flags itself, so the viewport's first read re-renders no more than
 * this on a wide screen.
 */
export function PendingPhoneCards({
  viewStore,
  chunks,
  chunkKeys,
  firstUnmounted,
  near,
  buildClosedCard,
  estimateServerCard,
  estimateOpenCard,
}: PendingPhoneCardsProps) {
  const pending = useStore(viewStore, (state) => state.codePending);
  const largePending = useStore(viewStore, (state) => state.largeCodePending);
  const leavesChunksOut = firstUnmounted < chunks.length;
  const awaitsLargeTrack = largePending && leavesChunksOut;
  if (awaitsLargeTrack) {
    const largeTrack = planPendingLargeTrack({
      chunks,
      firstUnmounted,
      estimateServerCard,
      estimateOpenCard,
    });
    const largeTrackStyle = buildTrackStyle(largeTrack);
    return (
      <div
        aria-hidden
        className={styles["track"]}
        data-testid="pending-phone-track"
        style={largeTrackStyle}
      />
    );
  }

  const awaitsPhoneCards = pending && leavesChunksOut;
  if (!awaitsPhoneCards) {
    return null;
  }

  const plan = planPendingPhoneCards({ chunks, firstUnmounted, near });
  const trackStyle = buildTrackStyle(plan);
  const cards = plan.cardIndexes.map((index) => ({
    key: chunkKeys[index] ?? String(index),
    card: buildClosedCard(index),
  }));
  return (
    <div className={styles["pending"]} data-testid="pending-phone-cards">
      {cards.map(({ key, card }) => (
        <div key={key} style={WINDOW_CARD_STYLE}>
          {card}
        </div>
      ))}
      <div aria-hidden className={styles["track"]} style={trackStyle} />
    </div>
  );
}
