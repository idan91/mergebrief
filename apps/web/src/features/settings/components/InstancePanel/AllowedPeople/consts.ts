import type { PeopleNotice } from "./types";
import { AddSteps, type TypingFlow } from "./types";

export const TYPING_FLOW: TypingFlow = { kind: AddSteps.TYPING };

export const LOGIN_INVALID: PeopleNotice = {
  key: "instance.people.problem.loginInvalid",
};
export const LOOKUP_FAILED: PeopleNotice = {
  key: "instance.people.problem.lookupFailed",
};
export const LIST_CHANGED: PeopleNotice = {
  key: "instance.people.problem.changed",
};
export const NOT_OPERATOR: PeopleNotice = {
  key: "instance.people.problem.notOperator",
};
export const SIGNED_OUT: PeopleNotice = {
  key: "instance.people.problem.signedOut",
};
export const SAVE_UNCONFIRMED: PeopleNotice = {
  key: "instance.people.problem.unconfirmed",
};

/** How many row shapes stand in for a list whose length is not yet known. */
export const LOADING_ROWS = ["first", "second"] as const;
