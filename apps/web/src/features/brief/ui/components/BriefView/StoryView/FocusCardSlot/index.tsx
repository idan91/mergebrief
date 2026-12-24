import { useDeferredValue, useState, type ReactNode } from "react";

import { getComposerHost, useReviewFlow } from "@web/features/review/session";
import { useReadingPosition } from "../../reading/reading-position";

export interface FocusCardSlotProps {
  chunkId: string;
  previousChunkId: string | undefined;
  nextChunkId: string | undefined;
  children: ReactNode;
}

/**
 * One card of the focused group, mounted when the reader first comes near it
 * and kept from then on: a card can hold a comment being edited, a reply in
 * flight or an open row, and none of those survive an unmount.
 */
export function FocusCardSlot({
  chunkId,
  previousChunkId,
  nextChunkId,
  children,
}: FocusCardSlotProps) {
  const current = useReadingPosition(
    (state) => state.activeChunkId === chunkId,
  );
  const besideCurrent = useReadingPosition(
    ({ activeChunkId }) =>
      activeChunkId !== null &&
      (activeChunkId === previousChunkId || activeChunkId === nextChunkId),
  );
  // A neighbour mounts after the step that brought the reader beside it, so
  // the step never waits on a card nobody sees yet.
  const near = useDeferredValue(besideCurrent, false);
  const hostsComposer = useReviewFlow(
    (state) => getComposerHost(state.composer) === chunkId,
  );
  const needed = current || near || hostsComposer;
  const [mounted, setMounted] = useState(needed);
  if (needed && !mounted) {
    setMounted(true);
  }

  return mounted ? children : null;
}
