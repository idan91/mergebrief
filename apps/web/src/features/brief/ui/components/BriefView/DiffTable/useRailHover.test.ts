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

it("dismisses the preview on a nested scroller outside the callout", () => {
  const { result } = renderHook(useRailHover);
  const marker = document.createElement("button");
  act(() => result.current.handleRailEnter({} as RailTarget, marker));
  fireEvent.scroll(document.body);
  expect(result.current.railHover).toBeNull();
});
