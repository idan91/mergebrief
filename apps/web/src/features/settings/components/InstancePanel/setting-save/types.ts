import type { SaveEffect, ValueOf } from "types";

import type { ViewerSignIn } from "@web/features/account";

/** How one read-back line differs from the stored setting; words mark it, never colour alone. */
export const ChangeMarks = {
  NEW: "new",
  CHANGED: "changed",
  REMOVED: "removed",
} as const;
export type ChangeMark = ValueOf<typeof ChangeMarks>;

/** One line of a setting read back; a line can hold the lines under it. */
export interface ReadBackLine {
  /** Stable among its siblings, for a list key. */
  readonly id: string;
  readonly text: string;
  readonly mark?: ChangeMark | undefined;
  readonly lines?: readonly ReadBackLine[] | undefined;
}

/** A setting read back as lines under a lead, never as one long sentence. */
export interface ReadBack {
  readonly lead: string;
  readonly lines: readonly ReadBackLine[];
}

/** One save an Operator asked for. It lives in page memory only, until it is sent or dropped. */
export interface SettingChange<Answer> {
  /** The change in words, for the dialog that holds it. */
  readonly summary: string;
  /** The new value as marked lines, for a setting a sentence cannot say. */
  readonly readBack?: ReadBack | undefined;
  /** A loosening change needs the host passphrase on an instance that set one. */
  readonly effect: SaveEffect;
  /** Sends the save with the host passphrase where it needs one; a refusal rejects with its `ApiError`. */
  readonly send: (passphrase: string | undefined) => Promise<Answer>;
  readonly onSaved: (answer: Answer) => void;
  /** What was caught when the save was refused or could not be sent. A sign-in too old, or a passphrase missing or wrong, never reaches it. */
  readonly onFailed: (error: unknown) => void;
  /** The control that asked, where focus returns when the dialog closes. */
  readonly opener?: HTMLElement | undefined;
  /** The leave-warning registration of the field that holds the change, where it has one. */
  readonly guardId?: string | undefined;
}

/** A change as the flow holds it, its answer's type folded away. */
export interface HeldChange {
  readonly summary: string;
  readonly readBack?: ReadBack | undefined;
  /** The dialog asks for the host passphrase and the save carries it. */
  readonly needsPassphrase: boolean;
  readonly run: (passphrase: string | undefined) => Promise<void>;
  readonly onFailed: (error: unknown) => void;
  readonly opener: HTMLElement | undefined;
  /** The leave-warning registrations holding the change: the flow's own and its field's. A sign-in in this tab lifts only these. */
  readonly guardIds: readonly string[];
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
  /** The dialog asks for the host passphrase alone, on a fresh sign-in. */
  PASSPHRASE: "passphrase",
} as const;

/** Why the passphrase dialog asks again. */
export const PassphraseProblems = {
  WRONG: "wrong",
} as const;
export type PassphraseProblem = ValueOf<typeof PassphraseProblems>;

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
  /** Typed in the dialog before the sign-in; it goes out with the save once the sign-in is confirmed. */
  readonly passphrase?: string;
}

export interface BlockedFlow extends HeldForSignIn {
  readonly kind: typeof SaveFlowKinds.BLOCKED;
}

export interface PassphraseFlow {
  readonly kind: typeof SaveFlowKinds.PASSPHRASE;
  readonly change: HeldChange;
  readonly madeBy: ViewerSignIn | undefined;
  readonly problem?: PassphraseProblem;
}

/** Where one save stands. One save is in flight at a time, so the panel holds one. */
export type SaveFlow =
  | { readonly kind: typeof SaveFlowKinds.IDLE }
  | { readonly kind: typeof SaveFlowKinds.SAVING; readonly change: HeldChange }
  | AskingFlow
  | WaitingFlow
  | BlockedFlow
  | PassphraseFlow;

/** A flow the sign-in dialog shows. */
export type SignInFlow = AskingFlow | WaitingFlow | BlockedFlow;

/** A flow that holds an unsaved change behind a dialog. */
export type HoldingFlow = SignInFlow | PassphraseFlow;

/** What a setting's editor needs of the panel's one save. */
export interface SettingSaver {
  /** A save is in flight or waits behind a dialog; every Save control is off. */
  readonly busy: boolean;
  /** The save itself is on the wire. */
  readonly saving: boolean;
  /** Sends the change, asking first for a sign-in when this one is too old and for the passphrase where the change needs it. Ignored while busy. */
  readonly submit: <Answer>(change: SettingChange<Answer>) => void;
}
