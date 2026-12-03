import { useEffect, useRef, useState, type RefObject } from "react";

export interface PinnedReading {
  /** Goes on a zero-height element directly above the sticky one. */
  readonly sentinelRef: RefObject<HTMLDivElement | null>;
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
  const sentinelRef = useRef<HTMLDivElement>(null);
  const [pinned, setPinned] = useState(false);

  useEffect(() => {
    const sentinel = sentinelRef.current;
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
    };
  }, []);

  return { sentinelRef, pinned };
}
