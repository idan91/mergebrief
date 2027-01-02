import type { ListNotice } from "../allowed-lists/types";
import { AddSteps, type LookingFlow, type TypingFlow } from "./types";

export const TYPING_FLOW: TypingFlow = { kind: AddSteps.TYPING };
export const LOOKING_FLOW: LookingFlow = { kind: AddSteps.LOOKING };

export const LOGIN_INVALID: ListNotice = {
  key: "instance.people.problem.loginInvalid",
};
export const LOOKUP_FAILED: ListNotice = {
  key: "instance.people.problem.lookupFailed",
};
