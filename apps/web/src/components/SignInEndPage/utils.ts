import {
  SIGN_IN_OUTCOME_PARAM,
  SignInOutcomes,
  type SignInOutcome,
} from "contract";

import { SIGN_IN_END_COPY, UNFINISHED_SIGN_IN_COPY } from "./consts";
import type { SignInEndCopy, SignInEndSearch } from "./types";

const KNOWN_OUTCOMES: ReadonlySet<string> = new Set(
  Object.values(SignInOutcomes),
);

function isSignInOutcome(value: unknown): value is SignInOutcome {
  return typeof value === "string" && KNOWN_OUTCOMES.has(value);
}

/** The end page's search; an outcome this bundle does not know reads as absent. */
export function parseSignInEndSearch(
  search: Record<string, unknown>,
): SignInEndSearch {
  const outcome = search[SIGN_IN_OUTCOME_PARAM];
  if (!isSignInOutcome(outcome)) {
    return {};
  }
  return { outcome };
}

export function getSignInEndCopy(
  outcome: SignInOutcome | undefined,
): SignInEndCopy {
  if (outcome === undefined) {
    return UNFINISHED_SIGN_IN_COPY;
  }
  return SIGN_IN_END_COPY[outcome];
}
