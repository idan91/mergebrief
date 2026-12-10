// The two single-value Instance settings an Operator saves. A revision is a
// decimal string, as on the `allowed` lists.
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

/**
 * What a save of the daily cap does to the Instance's guard. Raising the cap
 * or lifting it is loosening; lowering it, or putting a cap on an unlimited
 * instance, is tightening. A cap saved unchanged is neither. The server
 * judges it against the value in effect; the page judges it against the value
 * it read, to know whether to ask for the host passphrase first.
 */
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
 * What a save of a retention window does to the Instance's guard, `null`
 * being forever. A shorter window, or a number after forever, lets the next
 * nightly purge delete rows it kept, so it is loosening; a longer window, or
 * forever after a number, is tightening. A window saved unchanged is
 * neither. The server judges it against the stored window, where one that
 * does not parse reads as forever; the page judges it against the window it
 * read, to know whether to ask for the typed confirmation and the host
 * passphrase first.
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
