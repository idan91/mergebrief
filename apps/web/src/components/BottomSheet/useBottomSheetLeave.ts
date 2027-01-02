import {
  useEffectEvent,
  useLayoutEffect,
  useState,
  type RefObject,
} from "react";

import { readTransitionMs } from "@web/utils/motion";
import type { BottomSheetLeave } from "./types";
import { releaseFocusWithin } from "./utils";

/**
 * The sheet's exit: `leave` marks it leaving and takes focus off it, and
 * `close` runs once the exit the stylesheet gives a leaving sheet has played,
 * at once where it gives none.
 */
export function useBottomSheetLeave(
  sheetRef: RefObject<HTMLElement | null>,
  close: () => void,
): BottomSheetLeave {
  const [leaving, setLeaving] = useState(false);
  const finishLeave = useEffectEvent(() => {
    setLeaving(false);
    close();
  });

  useLayoutEffect(() => {
    if (!leaving) {
      return;
    }

    const sheet = sheetRef.current;
    const exitMs = sheet === null ? 0 : readTransitionMs(sheet);
    if (exitMs === 0) {
      finishLeave();
      return;
    }

    const exitEnd = window.setTimeout(finishLeave, exitMs);
    return () => window.clearTimeout(exitEnd);
  }, [leaving, sheetRef]);

  function leave(): void {
    // A leaving sheet is inert, and a browser moves focus off an inert
    // element only at its next frame: a key pressed before then would still
    // reach the focused action.
    releaseFocusWithin(sheetRef.current ?? undefined);
    setLeaving(true);
  }

  return { leaving, leave };
}
