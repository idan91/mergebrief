import type { AllowedPersonView } from "contract";

import type { ListNotice } from "../allowed-lists/types";

export const AddSteps = {
  TYPING: "typing",
  LOOKING: "looking",
  /** GitHub answered a person; the Operator confirms them before the add. */
  FOUND: "found",
} as const;

export interface TypingFlow {
  readonly kind: typeof AddSteps.TYPING;
  /** Why the last lookup found nobody to confirm. */
  readonly problem?: ListNotice;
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
  readonly problem?: ListNotice;
}

/** Where adding a person stands: one field, since each step holds what the others cannot. */
export type AddFlow = TypingFlow | LookingFlow | FoundFlow;

/** What the list does to the login field from outside: land focus on it, and empty it after an add. */
export interface LoginFieldHandle {
  focus: () => void;
  clear: () => void;
}
