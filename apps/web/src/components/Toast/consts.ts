import { ToastLinePhases, type ToastLineHold } from "./types";

export const TOAST_VISIBLE_MS = 4200;
/** Long enough to read the line and reach its action. */
export const TOAST_ACTION_VISIBLE_MS = 8000;

export const NO_TOAST_LINE_HELD: ToastLineHold = {
  phase: ToastLinePhases.HIDDEN,
};
