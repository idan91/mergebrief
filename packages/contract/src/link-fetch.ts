// Link fetching as an Operator saves it: the mode, the allowlisted hosts and
// the character budget as one form. A revision is a decimal string, as on
// the other Instance settings.
import { SaveEffects, type SaveEffect } from "types/instance-settings";
import {
  LinkFetchModes,
  type LinkFetchMode,
  type LinkFetchPolicy,
} from "types/link-fetch";

/** The most hosts one allowlist save carries, for the page to mirror. */
export const LinkFetchBounds = {
  MAX_HOSTS: 100,
} as const;

/**
 * The form as a save sends it, in the config file's `linkFetch` shape:
 * `hosts` only under the allowlist, which needs one, and refused under any
 * other mode, even empty; no `maxTotalChars` saves the default.
 */
export interface LinkFetchForm {
  readonly mode: LinkFetchMode;
  readonly hosts?: readonly string[];
  readonly maxTotalChars?: number;
}

/** `set-link-fetch`: the whole form. */
export interface SetLinkFetchBody {
  readonly value: LinkFetchForm;
  readonly readRevision: string;
}

/** The answer to a save: the form as stored, each host once. */
export interface LinkFetchSavedResponse {
  readonly revision: string;
  readonly value: LinkFetchPolicy;
}

/** How many links each mode lets the fetcher read, from none up. */
const MODE_REACH: Readonly<Record<LinkFetchMode, number>> = {
  [LinkFetchModes.OFF]: 0,
  [LinkFetchModes.ALLOWLIST]: 1,
  [LinkFetchModes.PUBLIC]: 2,
};

/**
 * What a save of the link fetching form does to the Instance's guard. A
 * wider mode (public, or an allowlist after off) or a host the allowlist did
 * not hold is loosening, even beside a removed one; a narrower mode or a
 * removed host alone is tightening; the budget alone is neither. The server
 * judges it against the stored form; the page judges it against the form it
 * read, to know whether to ask for the host passphrase first.
 */
export function decideLinkFetchEffect(
  current: LinkFetchPolicy,
  next: LinkFetchPolicy,
): SaveEffect {
  const reachMoved = MODE_REACH[next.mode] - MODE_REACH[current.mode];
  if (reachMoved > 0) {
    return SaveEffects.LOOSENING;
  }
  if (reachMoved < 0) {
    return SaveEffects.TIGHTENING;
  }
  if (next.mode !== LinkFetchModes.ALLOWLIST) {
    return SaveEffects.NEITHER;
  }
  const held = new Set(current.hosts);
  if (next.hosts.some((host) => !held.has(host))) {
    return SaveEffects.LOOSENING;
  }
  const kept = new Set(next.hosts);
  if (current.hosts.some((host) => !kept.has(host))) {
    return SaveEffects.TIGHTENING;
  }
  return SaveEffects.NEITHER;
}
