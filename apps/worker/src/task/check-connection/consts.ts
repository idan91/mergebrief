import { ConnectionStates, type ConnectionState } from "types/connections";

/** The states a check acts on: a saved secret waiting for it, or the one in use. */
export const CHECKABLE_STATES: readonly ConnectionState[] = [
  ConnectionStates.PENDING,
  ConnectionStates.ACTIVE,
  ConnectionStates.FAILING,
];

/** What a row keeps when the provider never answered: nothing of the provider's is known. */
export const UNREACHABLE_ERROR =
  "the provider could not be reached, so the key was not checked: save the key again";
