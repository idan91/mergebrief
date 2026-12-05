import { useCallback, useState, type RefCallback } from "react";

export interface NearViewportReading<T extends Element> {
  readonly targetRef: RefCallback<T>;
  /** True from the first time the target comes within the margin; it never turns false again. */
  readonly near: boolean;
}

function hasNoObserver(): boolean {
  return typeof IntersectionObserver === "undefined";
}

/** A box with no size has not been laid out, so where it sits says nothing yet. */
function isWithinMargin(target: Element, marginPx: number): boolean {
  const box = target.getBoundingClientRect();
  if (box.width === 0 && box.height === 0) {
    return false;
  }
  return box.top <= window.innerHeight + marginPx && box.bottom >= -marginPx;
}

/**
 * Whether an element has come within `marginPx` above or below the viewport
 * yet, so work for content far down a long page can wait until the reader
 * gets close. A browser with no IntersectionObserver reads as near from the
 * start.
 */
export function useNearViewport<T extends Element>(
  marginPx: number,
): NearViewportReading<T> {
  const [near, setNear] = useState(hasNoObserver);
  // A ref callback, so the observer is bound to the element React attaches;
  // stable per margin, so it binds once.
  const targetRef = useCallback(
    (target: T | null) => {
      if (target === null || hasNoObserver()) {
        return undefined;
      }
      // An observer reports after the first paint. A target already in reach
      // is read here, in the commit, so it never paints as far.
      if (isWithinMargin(target, marginPx)) {
        setNear(true);
        return undefined;
      }
      const rootMargin = `${String(marginPx)}px 0px`;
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
    [marginPx],
  );

  return { targetRef, near };
}
