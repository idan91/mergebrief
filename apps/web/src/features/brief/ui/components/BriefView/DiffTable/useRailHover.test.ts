// @vitest-environment jsdom
import { act, fireEvent, renderHook } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import type { RailTarget } from "./types";
import { useRailHover } from "./useRailHover";

afterEach(() => {
  vi.unstubAllGlobals();
});

it("ignores queued scrolls and closes the preview on movement", () => {
  const { result } = renderHook(useRailHover);
  const marker = document.createElement("button");
  const target = {} as RailTarget;
  vi.stubGlobal("scrollY", 21);
  act(() => result.current.handleRailEnter(target, marker));
  fireEvent.scroll(document);
  expect(result.current.railHover?.el).toBe(marker);

  vi.stubGlobal("scrollY", 22);
  fireEvent.scroll(document);
  expect(result.current.railHover).toBeNull();
});

it("keeps a focused preview through a scroll anchoring adjustment", () => {
  const { result } = renderHook(useRailHover);
  const marker = document.createElement("button");
  document.body.append(marker);
  try {
    marker.focus();
    const rect = vi.spyOn(marker, "getBoundingClientRect");
    rect.mockReturnValue(new DOMRect(0, 169.06));
    vi.stubGlobal("scrollY", 21);
    act(() => result.current.handleRailEnter({} as RailTarget, marker));

    rect.mockReturnValue(new DOMRect(0, 169.22));
    vi.stubGlobal("scrollY", 20);
    fireEvent.scroll(document);
    expect(result.current.railHover?.el).toBe(marker);

    rect.mockReturnValue(new DOMRect(0, 170.22));
    vi.stubGlobal("scrollY", 19);
    fireEvent.scroll(document);
    expect(result.current.railHover).toBeNull();
  } finally {
    marker.remove();
  }
});

it("dismisses the preview on a nested scroller outside the callout", () => {
  const { result } = renderHook(useRailHover);
  const marker = document.createElement("button");
  act(() => result.current.handleRailEnter({} as RailTarget, marker));
  fireEvent.scroll(document.body);
  expect(result.current.railHover).toBeNull();
});
