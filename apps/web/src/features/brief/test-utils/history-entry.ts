import { HISTORY_KEY } from "@web/utils/review-return";
import {
  ROUTER_SCROLL_STORAGE_KEY,
  type HistoryEntryScrollOffset,
} from "../ui/components/BriefView/reading/saved-scroll-offset-storage";

const RETURNED_HISTORY_ENTRY = "returned-entry";
const FRESH_HISTORY_ENTRY = "fresh-entry";

/** Where a reader left a long Brief, for a test that returns to it. */
export const savedScrollOffsetFixture: HistoryEntryScrollOffset = {
  scrollX: 0,
  scrollY: 18_400,
};

/** The scroll that puts the page back at `savedScrollOffsetFixture`. */
export const savedScrollFixture: ScrollToOptions = {
  top: savedScrollOffsetFixture.scrollY,
  left: savedScrollOffsetFixture.scrollX,
  behavior: "instant",
};

/** Puts the page on a history entry the router's storage holds `saved` for. */
export function stubSavedHistoryEntry(saved: unknown): void {
  const savedEntries = { [RETURNED_HISTORY_ENTRY]: saved };
  window.sessionStorage.setItem(
    ROUTER_SCROLL_STORAGE_KEY,
    JSON.stringify(savedEntries),
  );
  window.history.replaceState({ [HISTORY_KEY]: RETURNED_HISTORY_ENTRY }, "");
}

/** Puts the page on a history entry the router saved this offset for, as a reload or a return to it finds it. */
export function stubReturnedHistoryEntry(
  offset: HistoryEntryScrollOffset,
): void {
  stubSavedHistoryEntry({ window: offset });
}

/** Moves the page to a history entry of its own, as a fresh navigation does; what the router saved for other entries stays. */
export function stubFreshHistoryEntry(): void {
  window.history.replaceState({ [HISTORY_KEY]: FRESH_HISTORY_ENTRY }, "");
}

export function resetHistoryEntry(): void {
  window.history.replaceState(null, "");
  window.sessionStorage.removeItem(ROUTER_SCROLL_STORAGE_KEY);
}
