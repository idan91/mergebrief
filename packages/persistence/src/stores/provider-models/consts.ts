import { ConnectionStates } from "types/connections";

/** How many rows one insert carries: ten bound values a row, far under the driver's limit. */
export const PROVIDER_MODEL_INSERT_CHUNK = 500;

/**
 * The states a check's verdict leaves its row in. A list is stored only for
 * a row still in one: a `pending` row was never decided, and a `retired` or
 * deleted one was replaced or removed while its check ran.
 */
export const LANDED_VERDICT_STATES = [
  ConnectionStates.ACTIVE,
  ConnectionStates.FAILING,
  ConnectionStates.REJECTED,
];
