import { useState, type PointerEvent } from "react";

import { TOOLTIP_REST } from "./consts";
import type { CalloutHover } from "./types";
import { useCalloutRest } from "./useCalloutRest";

/**
 * The hover half of a callout: open once the pointer has earned its rest on
 * the anchor (`useCalloutRest`). The caller mounts `Callout` while `open` and
 * hands it `close`; the callout's own hover system decides when to leave.
 */
export function useCalloutHover(): CalloutHover {
  const [open, setOpen] = useState(false);
  const rest = useCalloutRest(TOOLTIP_REST);

  function arm(event: PointerEvent): void {
    rest.arm(event, () => setOpen(true));
  }

  // An explicit open or close outranks a rest still counting: a blur must
  // not be undone by the timer a pointer armed before the focus.
  function show(): void {
    rest.disarm();
    setOpen(true);
  }

  function close(): void {
    rest.disarm();
    setOpen(false);
  }

  return { open, arm, disarm: rest.disarm, show, close };
}
