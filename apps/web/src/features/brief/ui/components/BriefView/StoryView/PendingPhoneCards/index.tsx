import type { ReactNode } from "react";
import { useStore } from "zustand";

import type { BriefChunk } from "../../../../../model/types";
import { WINDOW_CARD_STYLE } from "../../reading/window-layout";
import type { BriefViewStore } from "../../store";
import type { PendingPhoneTrackStyle } from "./types";
import { planPendingPhoneCards } from "./utils";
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
}

/**
 * The rest of a group on a phone before the viewport is read: the closed
 * cards and the track that take the place of the server's own tracks, which
 * are sized for open cards. A wide screen never shows either. It reads the
 * pending flag itself, so the viewport's first read re-renders no more than
 * this on a wide screen.
 */
export function PendingPhoneCards({
  viewStore,
  chunks,
  chunkKeys,
  firstUnmounted,
  near,
  buildClosedCard,
}: PendingPhoneCardsProps) {
  const pending = useStore(viewStore, (state) => state.codePending);
  const leavesChunksOut = firstUnmounted < chunks.length;
  const awaitsPhoneCards = pending && leavesChunksOut;
  if (!awaitsPhoneCards) {
    return null;
  }

  const plan = planPendingPhoneCards({ chunks, firstUnmounted, near });
  const trackStyle: PendingPhoneTrackStyle = {
    "--pending-track": `${plan.trackPx}px`,
    "--pending-track-landscape": `${plan.landscapeTrackPx}px`,
  };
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
