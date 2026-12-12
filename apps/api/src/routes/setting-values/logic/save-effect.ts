// How the audit row writes a draft wait and a generator knob, and which
// revision a single-value save is checked against.
import type { AuditSettingValue } from "../../../product-operations/audit";

/** How the audit row writes a draft wait of `null`, and a knob switched off. */
export const DRAFT_DEBOUNCE_OFF_TOKEN = "off";
/** How the audit row writes a knob switched on. */
export const KNOB_ON_TOKEN = "on";
/** How the audit row writes a knob that is not set, so its default applies. */
export const KNOB_DEFAULT_TOKEN = "default";

/** The draft wait as the audit row writes it: seconds, or `off`. */
export function toAuditDraftDebounce(seconds: number | null): number | string {
  return seconds ?? DRAFT_DEBOUNCE_OFF_TOKEN;
}

/** A knob as the audit row writes it: its number or word, `on` or `off`, or `default` when not set. */
export function toAuditKnob(
  value: string | number | boolean | null | undefined,
): AuditSettingValue {
  if (value === null || value === undefined) {
    return KNOB_DEFAULT_TOKEN;
  }
  if (typeof value === "boolean") {
    return value ? KNOB_ON_TOKEN : DRAFT_DEBOUNCE_OFF_TOKEN;
  }
  return value;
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
