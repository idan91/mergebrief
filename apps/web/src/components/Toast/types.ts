import type { ValueOf } from "types/utils";

/** What keeps a result line on screen: the pointer over it, focus inside it, or its action waiting on a request. */
export const ToastHoldSources = {
  POINTER: "pointer",
  FOCUS: "focus",
  PENDING: "pending",
} as const;
export type ToastHoldSource = ValueOf<typeof ToastHoldSources>;

export interface ToastAction {
  label: string;
  run: () => void;
  /** Spoken with the message, for a reader who cannot see where the action sits. */
  hint?: string;
}

/** What a result line paints: its words and, with an action, that action's label. */
export interface ToastLine {
  readonly message: string;
  readonly actionLabel: string | undefined;
}

export const ToastLinePhases = {
  HIDDEN: "hidden",
  SHOWN: "shown",
  /** The toast's exit is playing. */
  LEAVING: "leaving",
} as const;

type ToastLinePhase = ValueOf<typeof ToastLinePhases>;

/** The last line with words, kept while the toast is on screen or leaving it. */
export type ToastLineHold =
  | { readonly phase: typeof ToastLinePhases.HIDDEN }
  | {
      readonly phase: Exclude<ToastLinePhase, typeof ToastLinePhases.HIDDEN>;
      readonly line: ToastLine | undefined;
    };
