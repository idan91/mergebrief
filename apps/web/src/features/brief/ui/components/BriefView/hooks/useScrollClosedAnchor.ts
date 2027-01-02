import { useEffect, useState, type Dispatch, type SetStateAction } from "react";

import { isInsideCallout } from "@web/components/Callout/utils";

/**
 * The element a brief disclosure's callout is anchored to, or null while it
 * is closed. A page scroll closes it, because the portal'd panel repositions
 * a frame late (stutter).
 */
export function useScrollClosedAnchor(): [
  Element | null,
  Dispatch<SetStateAction<Element | null>>,
] {
  const [anchor, setAnchor] = useState<Element | null>(null);

  useEffect(() => {
    if (anchor === null) {
      return;
    }
    const close = (event: Event) => {
      if (!isInsideCallout(event.target)) {
        setAnchor(null);
      }
    };
    window.addEventListener("scroll", close, { capture: true, passive: true });
    return () => window.removeEventListener("scroll", close, { capture: true });
  }, [anchor]);

  return [anchor, setAnchor];
}
