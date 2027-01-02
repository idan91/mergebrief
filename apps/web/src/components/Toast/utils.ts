import { NO_TOAST_LINE_HELD } from "./consts";
import { ToastLinePhases, type ToastLine, type ToastLineHold } from "./types";

function isSameToastLine(
  line: ToastLine | undefined,
  other: ToastLine | undefined,
): boolean {
  const sameWords = line?.message === other?.message;
  const sameAction = line?.actionLabel === other?.actionLabel;
  const sameLine = sameWords && sameAction;
  return sameLine;
}

/** The toast is on screen: it keeps `line`, or the line before where there is none. */
export function showToastLine(
  hold: ToastLineHold,
  line: ToastLine | undefined,
): ToastLineHold {
  const kept = hold.phase === ToastLinePhases.HIDDEN ? undefined : hold.line;
  const shownLine = line ?? kept;
  const unchanged =
    hold.phase === ToastLinePhases.SHOWN &&
    isSameToastLine(hold.line, shownLine);
  return unchanged ? hold : { phase: ToastLinePhases.SHOWN, line: shownLine };
}

/** The toast starts to leave: a shown line stays for the exit. */
export function leaveToastLine(hold: ToastLineHold): ToastLineHold {
  if (hold.phase !== ToastLinePhases.SHOWN) {
    return hold;
  }

  return { phase: ToastLinePhases.LEAVING, line: hold.line };
}

/** The exit has played: nothing is held. */
export function endToastLineLeave(hold: ToastLineHold): ToastLineHold {
  return hold.phase === ToastLinePhases.LEAVING ? NO_TOAST_LINE_HELD : hold;
}

/** The line to paint where the live region has none. */
export function pickHeldToastLine(
  hold: ToastLineHold,
  regionEmpty: boolean,
): ToastLine | undefined {
  if (!regionEmpty) {
    return undefined;
  }

  return hold.phase === ToastLinePhases.HIDDEN ? undefined : hold.line;
}
