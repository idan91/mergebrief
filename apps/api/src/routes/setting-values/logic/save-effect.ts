// How the audit row writes a draft wait, and which revision a save of the
// daily cap or the draft wait is checked against.

/** How the audit row writes a draft wait of `null`. */
export const DRAFT_DEBOUNCE_OFF_TOKEN = "off";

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
