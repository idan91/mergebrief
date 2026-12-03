import { useLayoutEffect, useRef, type RefObject } from "react";

/**
 * A ref holding the value of the render on screen, written in the layout
 * phase of its commit. A frame, timer or settle that runs after the commit
 * reads that render's value before any passive effect has run, and a render
 * React discards never reaches the ref. A child's layout effect runs before
 * this write and still reads the previous value. `useLatestRef` writes after
 * paint.
 */
export function useCommittedRef<T>(value: T): RefObject<T> {
  const ref = useRef(value);
  useLayoutEffect(() => {
    ref.current = value;
  });
  return ref;
}
