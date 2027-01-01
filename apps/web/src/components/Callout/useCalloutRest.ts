import { useEffect, useRef, type PointerEvent } from "react";

import { STAYS_THROUGH_PAGE_SCROLL } from "./consts";
import type { CalloutRest, CalloutRestPolicy } from "./types";
import { areCalloutsWarm, startCalloutRest } from "./utils";

/**
 * The wait before a hover opens anything: a pointer earns `onRest` by staying
 * on the anchor for the delay, at once while another callout is warm, never
 * for a touch (it gets no leave until the finger lifts, so what it opened
 * would have no close), never once an Escape or, by `policy`, a page scroll
 * has ended the wait, and never after the anchor unmounts.
 */
export function useCalloutRest(
  policy: CalloutRestPolicy = STAYS_THROUGH_PAGE_SCROLL,
): CalloutRest {
  const cancelWait = useRef<(() => void) | undefined>(undefined);
  useEffect(() => () => cancelWait.current?.(), []);

  function disarm(): void {
    cancelWait.current?.();
    cancelWait.current = undefined;
  }

  function arm(event: PointerEvent, onRest: () => void): void {
    if (event.pointerType === "touch") {
      return;
    }
    disarm();
    if (areCalloutsWarm()) {
      onRest();
      return;
    }
    cancelWait.current = startCalloutRest(onRest, policy);
  }

  return { arm, disarm };
}
