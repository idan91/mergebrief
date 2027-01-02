// Link fetching as an Operator saves it: the mode, the allowlisted hosts and
// the character budget as one form. A revision is a decimal string, as on
// the other Instance settings.
import { SaveEffects, type SaveEffect } from "types/instance-settings";
import {
  LinkFetchModes,
  type LinkFetchMode,
  type LinkFetchPolicy,
} from "types/link-fetch";
import type { SettingSaveBody, SettingSavedResponse } from "./setting-values";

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
export type SetLinkFetchBody = SettingSaveBody<LinkFetchForm>;

/** The answer to a save: the form as stored, each host once. */
export type LinkFetchSavedResponse = SettingSavedResponse<LinkFetchPolicy>;

/** How many links each mode lets the fetcher read, from none up. */
const MODE_REACH: Readonly<Record<LinkFetchMode, number>> = {
  [LinkFetchModes.OFF]: 0,
  [LinkFetchModes.ALLOWLIST]: 1,
  [LinkFetchModes.PUBLIC]: 2,
};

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
