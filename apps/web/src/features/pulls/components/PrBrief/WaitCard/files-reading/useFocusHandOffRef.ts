import { useCallback, type RefCallback } from "react";

/**
 * A ref for a container the diff's read takes off the page. When it leaves
 * holding focus, on itself or on anything in it, focus goes to `findNext`'s
 * element, so the reader's place never drops to the page.
 */
export function useFocusHandOffRef<Container extends HTMLElement>(
  findNext: () => HTMLElement | null,
): RefCallback<Container> {
  return useCallback(
    (container: Container | null) => {
      if (container === null) {
        return undefined;
      }

      // A ref's cleanup runs while the leaving container is still in the document.
      return () => {
        if (!container.contains(document.activeElement)) {
          return;
        }
        queueMicrotask(() => {
          findNext()?.focus();
        });
      };
    },
    [findNext],
  );
}
