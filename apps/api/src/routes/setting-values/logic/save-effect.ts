// What a save of the daily cap or the draft wait does to the Instance's
// guard, and how the audit row writes each value. Judged against the value in
// effect when the route read it, never against the value the page showed.
import {
  type DailyCap,
  SaveEffects,
  type SaveEffect,
  DailyCaps,
} from "types/instance-settings";

/** How the audit row writes a draft wait of `null`. */
export const DRAFT_DEBOUNCE_OFF_TOKEN = "off";

/**
 * Raising the cap or lifting it is loosening; lowering it, or putting a cap
 * on an unlimited instance, is tightening. A cap saved unchanged is neither.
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

/** The draft wait as the audit row writes it: seconds, or `off`. */
export function toAuditDraftDebounce(seconds: number | null): number | string {
  return seconds ?? DRAFT_DEBOUNCE_OFF_TOKEN;
}

/**
 * The revision the store's stale check runs against: the page's, unless it
 * is later than the reading the route judged the effect on. A revision from
 * the future would let a change landing after that reading slip past the
 * check, and the effect would then be judged against a value no longer in
 * effect.
 */
export function chooseStaleCheckRevision(
  pageRevision: bigint,
  readingRevision: bigint,
): bigint {
  return pageRevision < readingRevision ? pageRevision : readingRevision;
}
