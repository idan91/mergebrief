import { useEffect, useRef, type PointerEvent } from "react";

import { CALLOUT_HOVER_DELAY_MS } from "./consts";
import type { CalloutRest } from "./types";
import { areCalloutsWarm } from "./utils";

/**
 * The wait before a hover opens anything: a pointer earns `onRest` by staying
 * on the anchor for the delay, at once while another callout is warm, never
 * for a touch (it gets no leave until the finger lifts, so what it opened
 * would have no close), and never after the anchor unmounts.
 */
export function useCalloutRest(): CalloutRest {
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);

  function arm(event: PointerEvent, onRest: () => void): void {
    if (event.pointerType === "touch") {
      return;
    }
    window.clearTimeout(timer.current);
    if (areCalloutsWarm()) {
      onRest();
      return;
    }
    timer.current = window.setTimeout(onRest, CALLOUT_HOVER_DELAY_MS);
  }

  function disarm(): void {
    window.clearTimeout(timer.current);
  }

  return { arm, disarm };
}
