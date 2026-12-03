import { useCallback, useEffect, useRef } from "react";

import { INSTANT_TO_START } from "./consts";

/** Frames a jump keeps re-landing for; the measured shift arrives on the third. */
const SETTLE_FRAMES = 5;

export interface SettledJump {
  /** Lands an element's top under the track at once, and again on the frames after. */
  jumpTo: (element: Element) => void;
  /** Drops the landings still to come, for a reader who has moved on. */
  cancelJump: () => void;
}

/**
 * A jump that holds where it landed. Diffs skipped off screen take their real
 * height as the jump brings them near, which moves the element after it has
 * landed: 8px on the third frame after a 48,000px jump. A pass on each of the
 * next frames holds it there, until the next jump, a filter or the page
 * leaving takes the frames back.
 */
export function useSettledJump(): SettledJump {
  const frameRef = useRef(0);

  const cancelJump = useCallback(() => {
    window.cancelAnimationFrame(frameRef.current);
  }, []);
  // Stable, so the callbacks built on it re-render no memoized tree row.
  const jumpTo = useCallback(
    (element: Element) => {
      const land = (framesLeft: number) => {
        element.scrollIntoView(INSTANT_TO_START);
        if (framesLeft > 0) {
          frameRef.current = window.requestAnimationFrame(() => {
            land(framesLeft - 1);
          });
        }
      };
      cancelJump();
      land(SETTLE_FRAMES);
    },
    [cancelJump],
  );

  useEffect(() => cancelJump, [cancelJump]);

  return { jumpTo, cancelJump };
}
