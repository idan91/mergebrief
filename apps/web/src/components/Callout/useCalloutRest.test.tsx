// @vitest-environment jsdom
import { renderHook } from "@testing-library/react";
import type { PointerEvent } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { startColdCalloutTimers } from "@web/test/callouts";

import { CALLOUT_HOVER_DELAY_MS } from "./consts";
import { useCalloutRest } from "./useCalloutRest";
import { holdCalloutsWarm } from "./utils";

afterEach(() => {
  vi.useRealTimers();
});

function makePointer(pointerType: string): PointerEvent {
  return { pointerType } as unknown as PointerEvent;
}

describe("useCalloutRest", () => {
  it("runs the rest once a mouse has stayed for the delay, not before", () => {
    startColdCalloutTimers();
    const onRest = vi.fn();
    const { result } = renderHook(() => useCalloutRest());

    result.current.arm(makePointer("mouse"), onRest);
    vi.advanceTimersByTime(CALLOUT_HOVER_DELAY_MS - 1);
    expect(onRest).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);

    expect(onRest).toHaveBeenCalledTimes(1);
  });

  it("a leave before the delay, a touch, or an unmount runs nothing", () => {
    startColdCalloutTimers();
    const onRest = vi.fn();
    const { result, unmount } = renderHook(() => useCalloutRest());

    result.current.arm(makePointer("mouse"), onRest);
    result.current.disarm();
    result.current.arm(makePointer("touch"), onRest);
    vi.advanceTimersByTime(CALLOUT_HOVER_DELAY_MS);
    result.current.arm(makePointer("mouse"), onRest);
    unmount();
    vi.advanceTimersByTime(CALLOUT_HOVER_DELAY_MS);

    expect(onRest).not.toHaveBeenCalled();
  });

  it("runs the rest at once while a callout is on screen", () => {
    startColdCalloutTimers();
    const release = holdCalloutsWarm();
    const onRest = vi.fn();
    const { result } = renderHook(() => useCalloutRest());

    result.current.arm(makePointer("mouse"), onRest);
    release();

    expect(onRest).toHaveBeenCalledTimes(1);
  });
});
