/** Shares of the time an explanation in parts has. */
export const SplitShares = {
  /** Kept for the call that joins the parts, and what follows it. */
  JOIN: 0.25,
  /** Kept for the checks after the last call. */
  FINISH: 0.05,
  /** With less than this left, no further call is made. */
  MIN_CALL: 0.05,
  /** The most one access check may wait for GitHub before it is made once more. */
  CHECK: 0.05,
} as const;
