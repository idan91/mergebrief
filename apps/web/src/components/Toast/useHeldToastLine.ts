import { useLayoutEffect, useState, type RefObject } from "react";

import { readTransitionMs } from "@web/utils/motion";
import type { ToastLine } from "./types";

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
  const [lastLine, setLastLine] = useState<ToastLine | undefined>(undefined);
  const [wasShown, setWasShown] = useState(shown);
  const [leaving, setLeaving] = useState(false);

  const lineChanged =
    lastLine?.message !== message || lastLine.actionLabel !== actionLabel;
  if (message !== "" && lineChanged) {
    setLastLine({ message, actionLabel });
  }
  if (shown !== wasShown) {
    setWasShown(shown);
    setLeaving(!shown);
  }

  useLayoutEffect(() => {
    if (!leaving) {
      return;
    }

    const endLeave = () => {
      setLeaving(false);
      setLastLine(undefined);
    };
    const toast = toastRef.current;
    const exitMs = toast === null ? 0 : readTransitionMs(toast);
    if (exitMs === 0) {
      endLeave();
      return;
    }

    const exitEnd = window.setTimeout(endLeave, exitMs);
    return () => window.clearTimeout(exitEnd);
  }, [leaving, toastRef]);

  const regionEmpty = message === "";
  const onScreen = shown || leaving;
  return regionEmpty && onScreen ? lastLine : undefined;
}
