// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";

import {
  resetHistoryEntry,
  savedScrollOffsetFixture,
  stubFreshHistoryEntry,
  stubReturnedHistoryEntry,
  stubSavedHistoryEntry,
} from "../../../../test-utils/history-entry";
import {
  readSavedScrollOffset,
  ROUTER_SCROLL_STORAGE_KEY,
} from "./saved-scroll-offset-storage";

afterEach(resetHistoryEntry);

describe("readSavedScrollOffset", () => {
  it("reads the offset the router saved for the page's history entry", () => {
    stubReturnedHistoryEntry(savedScrollOffsetFixture);

    expect(readSavedScrollOffset()).toEqual(savedScrollOffsetFixture);
  });

  it("finds none on a fresh navigation's own history entry", () => {
    stubReturnedHistoryEntry(savedScrollOffsetFixture);
    stubFreshHistoryEntry();

    expect(readSavedScrollOffset()).toBeUndefined();
  });

  it("finds none where the page has no history entry yet", () => {
    stubReturnedHistoryEntry(savedScrollOffsetFixture);
    window.history.replaceState(null, "");

    expect(readSavedScrollOffset()).toBeUndefined();
  });

  it("finds none where the router stored nothing", () => {
    stubReturnedHistoryEntry(savedScrollOffsetFixture);
    window.sessionStorage.removeItem(ROUTER_SCROLL_STORAGE_KEY);

    expect(readSavedScrollOffset()).toBeUndefined();
  });

  it("finds none in storage that does not parse", () => {
    stubReturnedHistoryEntry(savedScrollOffsetFixture);
    window.sessionStorage.setItem(ROUTER_SCROLL_STORAGE_KEY, "{");

    expect(readSavedScrollOffset()).toBeUndefined();
  });

  it.each([
    { saved: {} },
    { saved: { window: { scrollX: 0 } } },
    { saved: { window: { scrollX: "0", scrollY: "18400" } } },
    { saved: [savedScrollOffsetFixture] },
  ])("finds none in an entry that holds $saved", ({ saved }) => {
    stubSavedHistoryEntry(saved);

    expect(readSavedScrollOffset()).toBeUndefined();
  });
});
