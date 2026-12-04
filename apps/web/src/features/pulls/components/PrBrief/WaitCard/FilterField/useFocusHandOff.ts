import { useLayoutEffect, type RefObject } from "react";

/**
 * A field that leaves the page holding focus hands it to `findNext`'s
 * element, so a read that fails under the reader never drops their focus to
 * the page.
 */
export function useFocusHandOff(
  fieldRef: RefObject<HTMLInputElement | null>,
  findNext: () => HTMLElement | null,
): void {
  // A layout effect, because its cleanup runs while the leaving field is still in the document.
  useLayoutEffect(() => {
    const field = fieldRef.current;
    return () => {
      const heldFocus = field !== null && document.activeElement === field;
      if (!heldFocus) {
        return;
      }
      queueMicrotask(() => {
        findNext()?.focus();
      });
    };
  }, [fieldRef, findNext]);
}
