import type { AllowedPersonView } from "contract";
import type { TranslationKey } from "i18n";

/** One line of catalog copy and what fills it. */
export interface PeopleNotice {
  readonly key: TranslationKey;
  readonly values?: Readonly<Record<string, string | number>>;
}

export const AddSteps = {
  TYPING: "typing",
  LOOKING: "looking",
  /** GitHub answered a person; the Operator confirms them before the add. */
  FOUND: "found",
} as const;

export interface TypingFlow {
  readonly kind: typeof AddSteps.TYPING;
  /** Why the last lookup found nobody to confirm. */
  readonly problem?: PeopleNotice;
}

export interface LookingFlow {
  readonly kind: typeof AddSteps.LOOKING;
  /** Names this lookup, so an answer to an earlier one changes nothing. */
  readonly token: number;
}

export interface FoundFlow {
  readonly kind: typeof AddSteps.FOUND;
  readonly person: AllowedPersonView;
  /** Why the last add of this person was not saved. */
  readonly problem?: PeopleNotice;
}

/** Where adding a person stands: one field, since each step holds what the others cannot. */
export type AddFlow = TypingFlow | LookingFlow | FoundFlow;

export const SentChangeKinds = {
  ADD: "add",
  REMOVE: "remove",
} as const;

/** The change this block last handed to the panel's save, so the right control says it is saving. */
export type SentChange =
  | { readonly kind: typeof SentChangeKinds.ADD }
  | { readonly kind: typeof SentChangeKinds.REMOVE; readonly entryId: string };

/** One listed person as a row says them. */
export interface PersonRow {
  readonly id: string;
  /** The login an Operator added them by, or their GitHub user id in words. */
  readonly name: string;
  readonly detail: string;
  readonly removing: boolean;
}

/** What the list does to the login field from outside: land focus on it, and empty it after an add. */
export interface LoginFieldHandle {
  focus: () => void;
  clear: () => void;
}
