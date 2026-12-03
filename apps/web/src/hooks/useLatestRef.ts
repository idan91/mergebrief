import { useEffect, useRef, type RefObject } from "react";

/**
 * A ref holding the latest rendered value, written in a passive effect after
 * paint. Read it in a later passive effect or a handler that must see this
 * render's value without listing it as a dependency. A layout effect, or a
 * child's passive effect, runs before the write and reads the previous value.
 * So can a handler in the frame after a refetch or a transition commits: a
 * value those change takes `useCommittedRef`.
 */
export function useLatestRef<T>(value: T): RefObject<T> {
  const ref = useRef(value);
  useEffect(() => {
    ref.current = value;
  });
  return ref;
}
