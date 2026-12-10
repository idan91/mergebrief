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

/** How long a started sign-in may take to come back from GitHub. */
export const SIGN_IN_ROUND_TRIP_SECONDS = 600;

const MINUTE_MS = 60_000;

/** How old a browser session's GitHub sign-in may be when it saves an Instance setting. */
export const SAVE_SIGN_IN_MAX_AGE_MS = 15 * MINUTE_MS;
