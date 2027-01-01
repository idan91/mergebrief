import { act } from "@testing-library/react";
import { onTestFinished, vi } from "vitest";

import { LEAVING_SHEET_SELECTOR } from "@web/components/BottomSheet/consts";

import { stubExitTransition } from "./transitions";

const SHEET_EXIT_MS = 120;

/**
 * Plays a sheet's whole exit with focus put on another control while it
 * plays, as a reader who keeps going does. `dismiss` sends the open sheet
 * away, and `onBlur` hears each time that control loses focus.
 */
export function moveFocusOnDuringSheetExit(
  dismiss: () => void,
  onBlur: () => void,
): HTMLButtonElement {
  vi.useFakeTimers();
  const exitStyle = stubExitTransition(SHEET_EXIT_MS, LEAVING_SHEET_SELECTOR);
  const control = document.createElement("button");
  control.addEventListener("blur", onBlur);
  document.body.append(control);
  onTestFinished(() => {
    vi.useRealTimers();
    exitStyle.remove();
    control.remove();
  });

  dismiss();
  control.focus();
  act(() => {
    vi.advanceTimersByTime(SHEET_EXIT_MS);
  });
  return control;
}
