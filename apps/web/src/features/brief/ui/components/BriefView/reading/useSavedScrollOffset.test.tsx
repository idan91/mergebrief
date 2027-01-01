// @vitest-environment jsdom
import { renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { MOBILE_QUERY } from "@web/hooks/useMobileViewport";
import { resetMediaQueries, setMediaQueryMatches } from "@web/test/setup";
import {
  resetHistoryEntry,
  stubFreshHistoryEntry,
  stubReturnedHistoryEntry,
} from "../../../../test-utils/history-entry";
import { useSavedScrollOffset } from "./useSavedScrollOffset";

const SAVED_OFFSET = { scrollX: 0, scrollY: 18_400 };
const SAVED_SCROLL = {
  top: SAVED_OFFSET.scrollY,
  left: SAVED_OFFSET.scrollX,
  behavior: "instant",
};

interface ViewportProps {
  viewportPending: boolean;
}

function renderSavedScrollOffset(viewportPending: boolean) {
  return renderHook(
    (props: ViewportProps) => useSavedScrollOffset(props.viewportPending),
    { initialProps: { viewportPending } },
  );
}

beforeEach(() => {
  vi.spyOn(window, "scrollTo").mockImplementation(() => undefined);
});

afterEach(() => {
  resetHistoryEntry();
  resetMediaQueries();
});

describe("useSavedScrollOffset", () => {
  it("applies the saved offset again once a phone reads its viewport", () => {
    setMediaQueryMatches(MOBILE_QUERY, true);
    stubReturnedHistoryEntry(SAVED_OFFSET);
    const { rerender } = renderSavedScrollOffset(true);

    rerender({ viewportPending: false });

    expect(window.scrollTo).toHaveBeenCalledTimes(1);
    expect(window.scrollTo).toHaveBeenCalledWith(SAVED_SCROLL);
  });

  it("waits while the viewport is not read", () => {
    setMediaQueryMatches(MOBILE_QUERY, true);
    stubReturnedHistoryEntry(SAVED_OFFSET);

    renderSavedScrollOffset(true);

    expect(window.scrollTo).not.toHaveBeenCalled();
  });

  it("applies the saved offset once, not at each later render", () => {
    setMediaQueryMatches(MOBILE_QUERY, true);
    stubReturnedHistoryEntry(SAVED_OFFSET);
    const { rerender } = renderSavedScrollOffset(true);
    rerender({ viewportPending: false });

    rerender({ viewportPending: false });

    expect(window.scrollTo).toHaveBeenCalledTimes(1);
  });

  it("leaves a fresh navigation where it is", () => {
    setMediaQueryMatches(MOBILE_QUERY, true);
    stubReturnedHistoryEntry(SAVED_OFFSET);
    stubFreshHistoryEntry();
    const { rerender } = renderSavedScrollOffset(true);

    rerender({ viewportPending: false });

    expect(window.scrollTo).not.toHaveBeenCalled();
  });

  it("leaves a wide screen, whose heights do not change, where it is", () => {
    stubReturnedHistoryEntry(SAVED_OFFSET);
    const { rerender } = renderSavedScrollOffset(true);

    rerender({ viewportPending: false });

    expect(window.scrollTo).not.toHaveBeenCalled();
  });

  it("leaves a page that mounts with its viewport read where it is", () => {
    setMediaQueryMatches(MOBILE_QUERY, true);
    stubReturnedHistoryEntry(SAVED_OFFSET);
    const { rerender } = renderSavedScrollOffset(false);

    rerender({ viewportPending: false });

    expect(window.scrollTo).not.toHaveBeenCalled();
  });
});
