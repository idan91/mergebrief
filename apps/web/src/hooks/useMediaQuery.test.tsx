// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { renderToString } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";

import { resetMediaQueries, setMediaQueryMatches } from "@web/test/setup";
import { useMediaQuery } from "./useMediaQuery";

const HOVER_QUERY = "(hover: none)";
const WIDTH_QUERY = "(width <= 880px)";

afterEach(resetMediaQueries);

describe("useMediaQuery", () => {
  it("answers the query at mount and after a change", () => {
    setMediaQueryMatches(HOVER_QUERY, true);
    const { result } = renderHook(() => useMediaQuery(HOVER_QUERY));
    expect(result.current).toBe(true);

    act(() => setMediaQueryMatches(HOVER_QUERY, false));
    expect(result.current).toBe(false);
  });

  it("follows the new query when the query changes", () => {
    const { result, rerender } = renderHook(useMediaQuery, {
      initialProps: HOVER_QUERY,
    });

    rerender(WIDTH_QUERY);
    act(() => setMediaQueryMatches(WIDTH_QUERY, true));

    expect(result.current).toBe(true);
  });

  it("subscribes once per query and stops listening after unmount", () => {
    const list = window.matchMedia(HOVER_QUERY);
    const listen = vi.spyOn(list, "addEventListener");
    const stop = vi.spyOn(list, "removeEventListener");
    vi.spyOn(window, "matchMedia").mockReturnValue(list);

    const { rerender, unmount } = renderHook(() => useMediaQuery(HOVER_QUERY));
    rerender();
    expect(listen).toHaveBeenCalledTimes(1);
    expect(stop).not.toHaveBeenCalled();

    unmount();
    expect(stop).toHaveBeenCalledTimes(1);
  });

  it("answers false on the server", () => {
    setMediaQueryMatches(HOVER_QUERY, true);
    function Probe() {
      return String(useMediaQuery(HOVER_QUERY));
    }

    expect(renderToString(<Probe />)).toBe("false");
  });
});
