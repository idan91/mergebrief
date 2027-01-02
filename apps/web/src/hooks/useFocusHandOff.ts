import { useLayoutEffect, useRef, type RefObject } from "react";

/**
 * A ref for a block that hands focus on when it unmounts while it holds it.
 * A layout cleanup runs before React detaches its nodes. `onLeave` must be
 * stable across renders, or the cleanup runs before the unmount.
 */
export function useFocusHandOff(
  onLeave: () => void,
): RefObject<HTMLDivElement | null> {
  const blockRef = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const block = blockRef.current;
    return () => {
      if (block?.contains(document.activeElement)) {
        onLeave();
      }
    };
  }, [onLeave]);

  return blockRef;
}
