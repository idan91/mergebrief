export {
  SignInFailures,
  SignInOutcomes,
  type SignInFailure,
  type SignInOutcome,
} from "./types";

export const SIGN_IN_FAILURE_PARAM = "error";

export const SIGN_IN_RETURN_PARAM = "returnTo";

/** On the sign-in start: set to `SEPARATE_SIGN_IN_WINDOW`, the sign-in ends on `SIGN_IN_END_PATH`. */
export const SIGN_IN_WINDOW_PARAM = "window";

export const SEPARATE_SIGN_IN_WINDOW = "separate";

/** The small page a sign-in started for the separate window ends on, whatever its outcome. */
export const SIGN_IN_END_PATH = "/sign-in/end";

/** Carries a `SignInOutcome` to `SIGN_IN_END_PATH`. */
export const SIGN_IN_OUTCOME_PARAM = "outcome";
