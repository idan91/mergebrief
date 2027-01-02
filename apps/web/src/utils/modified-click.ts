import type { MouseEvent } from "react";

/** A click the browser opens elsewhere: a new tab, a new window or a download. */
export function isModifiedClick(event: MouseEvent): boolean {
  return (
    event.button !== 0 ||
    event.metaKey ||
    event.ctrlKey ||
    event.shiftKey ||
    event.altKey
  );
}
