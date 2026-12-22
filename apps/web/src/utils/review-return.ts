/** TanStack's identity for one history entry, independent of the URL. */
export const HISTORY_KEY = "__TSR_key";

/** Where TanStack keeps an entry's position in the history. */
export const HISTORY_INDEX = "__TSR_index";

/** Identifies the guest change that owns a Show in Full brief button. */
export const CHANGE_RETURN_ATTRIBUTE = "data-change-return";

/** The root comment whose original revision a button opens. */
export const REVISION_JUMP_ATTRIBUTE = "data-revision-jump";

export function restoreReviewControl(control: HTMLElement, top: number): void {
  const box = control.getBoundingClientRect();
  if (top < 0 || top + box.height > window.innerHeight) {
    control.scrollIntoView({ block: "center", behavior: "instant" });
  } else {
    window.scrollBy({ top: box.top - top, behavior: "instant" });
  }
  control.focus({ preventScroll: true });
}
