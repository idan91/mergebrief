// @vitest-environment jsdom
import { renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { DOUBLE_CLICK_MS } from "./consts";
import { useAfterPress } from "./useAfterPress";

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("useAfterPress", () => {
  it("runs a change at once when no press came before it", () => {
    const { result } = renderHook(() => useAfterPress());
    const change = vi.fn();

    result.current.runAfterPress(change);

    expect(change).toHaveBeenCalledTimes(1);
  });

  it("holds a change until the press is a double click old", () => {
    const { result } = renderHook(() => useAfterPress());
    const change = vi.fn();
    result.current.recordPress();
    vi.advanceTimersByTime(DOUBLE_CLICK_MS - 100);

    result.current.runAfterPress(change);
    vi.advanceTimersByTime(99);
    expect(change).not.toHaveBeenCalled();

    vi.advanceTimersByTime(1);
    expect(change).toHaveBeenCalledTimes(1);
  });

  it("counts from the newest press", () => {
    const { result } = renderHook(() => useAfterPress());
    const change = vi.fn();
    result.current.recordPress();
    result.current.runAfterPress(change);
    vi.advanceTimersByTime(DOUBLE_CLICK_MS - 1);

    result.current.recordPress();
    vi.advanceTimersByTime(DOUBLE_CLICK_MS - 1);
    expect(change).not.toHaveBeenCalled();

    vi.advanceTimersByTime(1);
    expect(change).toHaveBeenCalledTimes(1);
  });

  it("runs held changes once each, in order, after an unmount too", () => {
    const { result, unmount } = renderHook(() => useAfterPress());
    const ran: string[] = [];
    result.current.recordPress();
    result.current.runAfterPress(() => ran.push("drop"));
    result.current.runAfterPress(() => ran.push("restore"));

    unmount();
    vi.advanceTimersByTime(DOUBLE_CLICK_MS);
    vi.advanceTimersByTime(DOUBLE_CLICK_MS);

    expect(ran).toEqual(["drop", "restore"]);
  });
});
