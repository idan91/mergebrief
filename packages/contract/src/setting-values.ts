// A revision is a decimal string, as on the `allowed` lists.
import {
  DailyCaps,
  SaveEffects,
  type DailyCap,
  type SaveEffect,
} from "types/instance-settings";

/** `set-daily-cap`: a positive whole number, or `unlimited`. */
export interface SetDailyCapBody {
  readonly value: DailyCap;
  readonly readRevision: string;
}

/** `set-draft-debounce`: a positive number of seconds, or `null` for no wait. */
export interface SetDraftDebounceBody {
  readonly value: number | null;
  readonly readRevision: string;
}

export interface DailyCapSavedResponse {
  readonly revision: string;
  readonly value: DailyCap;
}

export interface DraftDebounceSavedResponse {
  readonly revision: string;
  readonly value: number | null;
}

export function decideDailyCapEffect(
  current: DailyCap,
  next: DailyCap,
): SaveEffect {
  if (current === next) {
    return SaveEffects.NEITHER;
  }
  if (next === DailyCaps.UNLIMITED) {
    return SaveEffects.LOOSENING;
  }
  if (current === DailyCaps.UNLIMITED) {
    return SaveEffects.TIGHTENING;
  }
  return next > current ? SaveEffects.LOOSENING : SaveEffects.TIGHTENING;
}

/** `set-pull-request-retention` and `set-audit-retention`: whole days, or `null` to keep rows forever. */
export interface SetRetentionBody {
  readonly value: number | null;
  readonly readRevision: string;
}

export interface RetentionSavedResponse {
  readonly revision: string;
  readonly value: number | null;
}

/** `set-update-check`: whether the instance asks the update URL for new releases. */
export interface SetUpdateCheckBody {
  readonly value: boolean;
  readonly readRevision: string;
}

export interface UpdateCheckSavedResponse {
  readonly revision: string;
  readonly value: boolean;
}

/**
 * `null` is forever. A shorter window is loosening: it lets the next nightly
 * purge delete rows it kept.
 */
export function decideRetentionEffect(
  current: number | null,
  next: number | null,
): SaveEffect {
  if (current === next) {
    return SaveEffects.NEITHER;
  }
  if (current === null) {
    return SaveEffects.LOOSENING;
  }
  if (next === null) {
    return SaveEffects.TIGHTENING;
  }
  return next < current ? SaveEffects.LOOSENING : SaveEffects.TIGHTENING;
}
