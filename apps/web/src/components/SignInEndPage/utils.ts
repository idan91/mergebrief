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

/**
 * One outcome value as the address wrote it. The route parses its search with
 * this a second time: the router hands back the address's own value for a key
 * `parseSignInEndSearch` left out.
 */
export function parseSignInOutcome(value: unknown): SignInOutcome | undefined {
  return isSignInOutcome(value) ? value : undefined;
}

/** The end page's search; an outcome this bundle does not know reads as absent. */
export function parseSignInEndSearch(
  search: Record<string, unknown>,
): SignInEndSearch {
  const outcome = parseSignInOutcome(search[SIGN_IN_OUTCOME_PARAM]);
  if (outcome === undefined) {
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
