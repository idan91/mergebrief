import { useLayoutEffect, useState, type RefObject } from "react";

import { readTransitionMs } from "@web/utils/motion";
import { NO_TOAST_LINE_HELD } from "./consts";
import { ToastLinePhases, type ToastLine, type ToastLineHold } from "./types";
import {
  endToastLineLeave,
  leaveToastLine,
  pickHeldToastLine,
  showToastLine,
} from "./utils";

/**
 * The last line, for the toast to paint where its live region has none:
 * through the exit, and through the frame the announcer blanks between two
 * lines. The region itself must empty then, or a repeat of the same words is
 * no DOM change and is never read. Nothing is held once the exit has played.
 */
export function useHeldToastLine(
  toastRef: RefObject<HTMLElement | null>,
  shown: boolean,
  message: string,
  actionLabel: string | undefined,
): ToastLine | undefined {
  const [hold, setHold] = useState<ToastLineHold>(NO_TOAST_LINE_HELD);

  const regionEmpty = message === "";
  const line = regionEmpty ? undefined : { message, actionLabel };
  const followed = shown ? showToastLine(hold, line) : leaveToastLine(hold);
  if (followed !== hold) {
    setHold(followed);
  }

  const leaving = hold.phase === ToastLinePhases.LEAVING;
  useLayoutEffect(() => {
    if (!leaving) {
      return;
    }

    const endLeave = () => setHold(endToastLineLeave);
    const toast = toastRef.current;
    const exitMs = toast === null ? 0 : readTransitionMs(toast);
    if (exitMs === 0) {
      endLeave();
      return;
    }

    const exitEnd = window.setTimeout(endLeave, exitMs);
    return () => window.clearTimeout(exitEnd);
  }, [leaving, toastRef]);

  return pickHeldToastLine(hold, regionEmpty);
}
