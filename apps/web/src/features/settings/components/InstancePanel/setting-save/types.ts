import type { ValueOf } from "types/utils";

import type { ViewerSignIn } from "@web/features/account";

/** One save an Operator asked for. It lives in page memory only, until it is sent or dropped. */
export interface SettingChange<Answer> {
  /** The change in words, for the dialog that asks for a sign-in. */
  readonly summary: string;
  /** Sends the save; a refusal rejects with its `ApiError`. */
  readonly send: () => Promise<Answer>;
  readonly onSaved: (answer: Answer) => void;
  /** What was caught when the save was refused or could not be sent. A sign-in that is too old never reaches it. */
  readonly onFailed: (error: unknown) => void;
  /** The control that asked, where focus returns when the dialog closes. */
  readonly opener?: HTMLElement | undefined;
}

/** A change as the flow holds it, its answer's type folded away. */
export interface HeldChange {
  readonly summary: string;
  readonly run: () => Promise<void>;
  readonly onFailed: (error: unknown) => void;
  readonly opener: HTMLElement | undefined;
}

/** Why the dialog is back at its first step with the change still unsaved. */
export const SignInSetbacks = {
  WINDOW_CLOSED: "window-closed",
  TIMED_OUT: "timed-out",
  CANCELLED: "cancelled",
  FAILED: "failed",
  GITHUB_UNAVAILABLE: "github-unavailable",
  NOT_ALLOWED: "not-allowed",
  DIFFERENT_PERSON: "different-person",
  UNCONFIRMED: "unconfirmed",
} as const;
export type SignInSetback = ValueOf<typeof SignInSetbacks>;

/** What a session read says about a sign-in that came back. */
export const SignInVerdicts = {
  CONFIRMED: "confirmed",
  DIFFERENT_PERSON: "different-person",
  /** The same person, on a sign-in still too old to save with. */
  STILL_OLD: "still-old",
  /** The read failed, or it does not say who signed in. */
  UNCONFIRMED: "unconfirmed",
} as const;
export type SignInVerdict = ValueOf<typeof SignInVerdicts>;

export const SaveFlowKinds = {
  IDLE: "idle",
  SAVING: "saving",
  /** The dialog asks for a sign-in. */
  ASKING: "asking",
  /** The sign-in window is open. */
  WAITING: "waiting",
  /** The browser refused to open the sign-in window. */
  BLOCKED: "blocked",
} as const;

interface HeldForSignIn {
  readonly change: HeldChange;
  /** Who made the change; the save goes out only if the sign-in comes back as them. */
  readonly madeBy: ViewerSignIn | undefined;
  /** When the dialog last asked, so it can say how old the sign-in is. */
  readonly askedAtMs: number;
}

export interface AskingFlow extends HeldForSignIn {
  readonly kind: typeof SaveFlowKinds.ASKING;
  readonly setback?: SignInSetback;
}

export interface WaitingFlow extends HeldForSignIn {
  readonly kind: typeof SaveFlowKinds.WAITING;
  /** Names this try, so a settle from an earlier one changes nothing. */
  readonly attempt: number;
}

export interface BlockedFlow extends HeldForSignIn {
  readonly kind: typeof SaveFlowKinds.BLOCKED;
}

/** Where one save stands. One save is in flight at a time, so the panel holds one. */
export type SaveFlow =
  | { readonly kind: typeof SaveFlowKinds.IDLE }
  | { readonly kind: typeof SaveFlowKinds.SAVING; readonly change: HeldChange }
  | AskingFlow
  | WaitingFlow
  | BlockedFlow;

/** A flow the sign-in dialog shows. */
export type SignInFlow = AskingFlow | WaitingFlow | BlockedFlow;

/** What a setting's editor needs of the panel's one save. */
export interface SettingSaver {
  /** A save is in flight or waits on a sign-in; every Save control is off. */
  readonly busy: boolean;
  /** The save itself is on the wire. */
  readonly saving: boolean;
  /** Sends the change, asking for a sign-in first when this one is too old. Ignored while busy. */
  readonly submit: <Answer>(change: SettingChange<Answer>) => void;
}
