import { useCallback, useState, type RefCallback } from "react";

export interface PinnedReading {
  /** Goes on a zero-height element directly above the sticky one. */
  readonly sentinelRef: RefCallback<HTMLDivElement>;
  readonly pinned: boolean;
}

/** The sentinel has left through the top edge, so what follows it is pinned there. */
function hasLeftThroughTop(entry: IntersectionObserverEntry): boolean {
  return !entry.isIntersecting && entry.boundingClientRect.top < 0;
}

/**
 * Whether a sticky element is resting or pinned to the viewport's top, read
 * from a sentinel above it: CSS has no selector for the pinned state.
 */
export function usePinned(): PinnedReading {
  const [pinned, setPinned] = useState(false);
  // A ref callback, so the observer follows a sentinel that mounts late or
  // leaves; stable, so React attaches it once per sentinel.
  const sentinelRef = useCallback((sentinel: HTMLDivElement | null) => {
    if (sentinel === null || typeof IntersectionObserver === "undefined") {
      return undefined;
    }
    const observer = new IntersectionObserver((entries) => {
      const latest = entries.at(-1);
      if (latest !== undefined) {
        setPinned(hasLeftThroughTop(latest));
      }
    });
    observer.observe(sentinel);

    return () => {
      observer.disconnect();
      setPinned(false);
    };
  }, []);

  return { sentinelRef, pinned };
}
