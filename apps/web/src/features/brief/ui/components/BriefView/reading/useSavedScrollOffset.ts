import { useLayoutEffect, useRef } from "react";

import { MOBILE_QUERY } from "@web/hooks/useMobileViewport";
import { readSavedScrollOffset } from "./saved-scroll-offset-storage";

/**
 * Puts a phone's reader back at the offset the router saved, in the commit
 * that replaces the server's pending heights with the screen's own. The
 * router restores one commit earlier, against heights the server sized
 * without a viewport, so its scroll can land clamped or displaced. The offset
 * was saved in this screen's layout, so the same offset lands where the
 * reader was. The two commits share a task, and the page's own arrivals
 * scroll in a later one, so nothing moves the page in between.
 */
export function useSavedScrollOffset(viewportPending: boolean): void {
  const wasPending = useRef(viewportPending);

  useLayoutEffect(() => {
    const viewportRead = wasPending.current && !viewportPending;
    wasPending.current = viewportPending;
    const heightsChanged =
      viewportRead && window.matchMedia(MOBILE_QUERY).matches;
    if (!heightsChanged) {
      return;
    }

    const saved = readSavedScrollOffset();
    if (saved !== undefined) {
      window.scrollTo({
        top: saved.scrollY,
        left: saved.scrollX,
        behavior: "instant",
      });
    }
  }, [viewportPending]);
}
