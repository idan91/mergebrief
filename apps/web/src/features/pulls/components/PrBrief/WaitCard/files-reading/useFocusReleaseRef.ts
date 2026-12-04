import { useCallback, type RefCallback } from "react";

/**
 * A ref for an element a new read takes off the page. When it leaves holding
 * focus, `release` hears of it, so focus can move on once that read settles.
 */
export function useFocusReleaseRef<Held extends HTMLElement>(
  release: () => void,
): RefCallback<Held> {
  return useCallback(
    (held: Held | null) => {
      if (held === null) {
        return undefined;
      }

      // A ref's cleanup runs while the leaving element is still in the document.
      return () => {
        if (held.contains(document.activeElement)) {
          release();
        }
      };
    },
    [release],
  );
}
