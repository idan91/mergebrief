import { useEffect, useEffectEvent, useState, type PointerEvent } from "react";

import { CLOSES_ON_PAGE_SCROLL } from "./consts";
import type { CalloutAnchor } from "./types";
import { useCalloutRest } from "./useCalloutRest";
import { isInsideCallout } from "./utils";

/**
 * The open state of a callout a disclosure anchors to its trigger. A mouse
 * that rests on the trigger opens it (`useCalloutRest`); the caller places it
 * for a click or a focus by its own rules, which drops a rest still counting
 * so that it cannot undo what they decided. A page scroll closes it, since
 * the portalled panel would follow its anchor a frame late, and ends a rest
 * still counting for the same reason.
 */
export function useCalloutAnchor(): CalloutAnchor {
  const [anchor, setAnchor] = useState<Element | undefined>(undefined);
  const rest = useCalloutRest(CLOSES_ON_PAGE_SCROLL);

  function place(next: Element | undefined): void {
    rest.disarm();
    setAnchor(next);
  }

  // Touch browsers send a mouseenter before the click, and the click would
  // toggle shut what the hover had just opened.
  function arm(event: PointerEvent, restAnchor: Element | undefined): void {
    if (event.pointerType === "mouse") {
      rest.arm(event, () => setAnchor(restAnchor));
    }
  }

  const closeOnPageScroll = useEffectEvent((event: Event) => {
    if (!isInsideCallout(event.target)) {
      place(undefined);
    }
  });
  useEffect(() => {
    if (anchor === undefined) {
      return;
    }
    const close = (event: Event) => closeOnPageScroll(event);
    window.addEventListener("scroll", close, { capture: true, passive: true });
    return () => window.removeEventListener("scroll", close, { capture: true });
  }, [anchor]);

  return { anchor, place, arm, disarm: rest.disarm };
}
