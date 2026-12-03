import { useCallback, useState, type RefCallback } from "react";

export interface NearViewportReading<T extends Element> {
  readonly targetRef: RefCallback<T>;
  /** True from the first time the target comes within the margin; it never turns false again. */
  readonly near: boolean;
}

function hasNoObserver(): boolean {
  return typeof IntersectionObserver === "undefined";
}

/**
 * Whether an element has come within `rootMargin` of the viewport yet, so
 * work for content far down a long page can wait until the reader gets close.
 * A browser with no IntersectionObserver reads as near from the start.
 */
export function useNearViewport<T extends Element>(
  rootMargin: string,
): NearViewportReading<T> {
  const [near, setNear] = useState(hasNoObserver);
  // A ref callback, so the observer is bound to the element React attaches;
  // stable per margin, so it binds once.
  const targetRef = useCallback(
    (target: T | null) => {
      if (target === null || hasNoObserver()) {
        return undefined;
      }
      const observer = new IntersectionObserver(
        (entries) => {
          if (entries.some((entry) => entry.isIntersecting)) {
            setNear(true);
            observer.disconnect();
          }
        },
        { rootMargin },
      );
      observer.observe(target);

      return () => {
        observer.disconnect();
      };
    },
    [rootMargin],
  );

  return { targetRef, near };
}
