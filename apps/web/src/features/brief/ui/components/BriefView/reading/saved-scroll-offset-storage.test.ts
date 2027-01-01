// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";

import {
  resetHistoryEntry,
  stubFreshHistoryEntry,
  stubReturnedHistoryEntry,
  stubSavedHistoryEntry,
} from "../../../../test-utils/history-entry";
import {
  readSavedScrollOffset,
  ROUTER_SCROLL_STORAGE_KEY,
} from "./saved-scroll-offset-storage";

const SAVED_OFFSET = { scrollX: 0, scrollY: 18_400 };

afterEach(resetHistoryEntry);

describe("readSavedScrollOffset", () => {
  it("reads the offset the router saved for the page's history entry", () => {
    stubReturnedHistoryEntry(SAVED_OFFSET);

    expect(readSavedScrollOffset()).toEqual(SAVED_OFFSET);
  });

  it("finds none on a fresh navigation's own history entry", () => {
    stubReturnedHistoryEntry(SAVED_OFFSET);
    stubFreshHistoryEntry();

    expect(readSavedScrollOffset()).toBeUndefined();
  });

  it("finds none where the page has no history entry yet", () => {
    stubReturnedHistoryEntry(SAVED_OFFSET);
    window.history.replaceState(null, "");

    expect(readSavedScrollOffset()).toBeUndefined();
  });

  it("finds none where the router stored nothing", () => {
    stubReturnedHistoryEntry(SAVED_OFFSET);
    window.sessionStorage.removeItem(ROUTER_SCROLL_STORAGE_KEY);

    expect(readSavedScrollOffset()).toBeUndefined();
  });

  it("finds none in storage that does not parse", () => {
    stubReturnedHistoryEntry(SAVED_OFFSET);
    window.sessionStorage.setItem(ROUTER_SCROLL_STORAGE_KEY, "{");

    expect(readSavedScrollOffset()).toBeUndefined();
  });

  it.each([
    { saved: {} },
    { saved: { window: { scrollX: 0 } } },
    { saved: { window: { scrollX: "0", scrollY: "18400" } } },
    { saved: [SAVED_OFFSET] },
  ])("finds none in an entry that holds $saved", ({ saved }) => {
    stubSavedHistoryEntry(saved);

    expect(readSavedScrollOffset()).toBeUndefined();
  });
});
