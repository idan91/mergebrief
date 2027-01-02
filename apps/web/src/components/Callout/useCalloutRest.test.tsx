// @vitest-environment jsdom
import { fireEvent, renderHook } from "@testing-library/react";
import type { PointerEvent } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { startColdCalloutTimers } from "@web/test/callouts";

import {
  ANCHORED_PREVIEW_REST,
  CALLOUT_HOVER_DELAY_MS,
  PREVIEW_HOVER_DELAY_MS,
  PREVIEW_REST,
  TOOLTIP_REST,
} from "./consts";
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
    const { result } = renderHook(() => useCalloutRest(TOOLTIP_REST));

    result.current.arm(makePointer("mouse"), onRest);
    vi.advanceTimersByTime(CALLOUT_HOVER_DELAY_MS - 1);
    expect(onRest).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);

    expect(onRest).toHaveBeenCalledTimes(1);
  });

  it("opens a preview sooner than a tooltip", () => {
    startColdCalloutTimers();
    const onTooltipRest = vi.fn();
    const onPreviewRest = vi.fn();
    const tooltip = renderHook(() => useCalloutRest(TOOLTIP_REST));
    const preview = renderHook(() => useCalloutRest(PREVIEW_REST));

    tooltip.result.current.arm(makePointer("mouse"), onTooltipRest);
    preview.result.current.arm(makePointer("mouse"), onPreviewRest);
    vi.advanceTimersByTime(PREVIEW_HOVER_DELAY_MS - 1);
    expect(onPreviewRest).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);

    expect(onPreviewRest).toHaveBeenCalledTimes(1);
    expect(onTooltipRest).not.toHaveBeenCalled();
  });

  it("a leave before the delay, a touch, or an unmount runs nothing", () => {
    startColdCalloutTimers();
    const onRest = vi.fn();
    const { result, unmount } = renderHook(() => useCalloutRest(TOOLTIP_REST));

    result.current.arm(makePointer("mouse"), onRest);
    result.current.disarm();
    result.current.arm(makePointer("touch"), onRest);
    vi.advanceTimersByTime(CALLOUT_HOVER_DELAY_MS);
    result.current.arm(makePointer("mouse"), onRest);
    unmount();
    vi.advanceTimersByTime(CALLOUT_HOVER_DELAY_MS);

    expect(onRest).not.toHaveBeenCalled();
  });

  it("runs nothing once Escape is pressed under a resting mouse", () => {
    startColdCalloutTimers();
    const onRest = vi.fn();
    const { result } = renderHook(() => useCalloutRest(TOOLTIP_REST));

    result.current.arm(makePointer("mouse"), onRest);
    fireEvent.keyDown(document.body, { key: "Escape" });
    vi.advanceTimersByTime(CALLOUT_HOVER_DELAY_MS);

    expect(onRest).not.toHaveBeenCalled();
  });

  it("follows its callout's rule for a scroll under a resting mouse", () => {
    startColdCalloutTimers();
    const onTooltipRest = vi.fn();
    const onPanelRest = vi.fn();
    const tooltip = renderHook(() => useCalloutRest(TOOLTIP_REST));
    const panel = renderHook(() => useCalloutRest(ANCHORED_PREVIEW_REST));

    tooltip.result.current.arm(makePointer("mouse"), onTooltipRest);
    panel.result.current.arm(makePointer("mouse"), onPanelRest);
    fireEvent.scroll(window);
    vi.advanceTimersByTime(CALLOUT_HOVER_DELAY_MS);

    expect(onTooltipRest).toHaveBeenCalledTimes(1);
    expect(onPanelRest).not.toHaveBeenCalled();
  });

  it("outlasts a late report of a scroll that ended before the rest", () => {
    startColdCalloutTimers();
    const onRest = vi.fn();
    const { result } = renderHook(() => useCalloutRest(ANCHORED_PREVIEW_REST));

    result.current.arm(makePointer("mouse"), onRest);
    fireEvent.scroll(document);
    vi.advanceTimersByTime(PREVIEW_HOVER_DELAY_MS);

    expect(onRest).toHaveBeenCalledTimes(1);
  });

  it("ends when the document scrolls on during the rest", () => {
    startColdCalloutTimers();
    const onRest = vi.fn();
    const { result } = renderHook(() => useCalloutRest(ANCHORED_PREVIEW_REST));

    result.current.arm(makePointer("mouse"), onRest);
    vi.spyOn(window, "scrollY", "get").mockReturnValue(1);
    fireEvent.scroll(document);
    vi.advanceTimersByTime(PREVIEW_HOVER_DELAY_MS);

    expect(onRest).not.toHaveBeenCalled();
  });

  it("counts a new rest from the start when the mouse enters again", () => {
    startColdCalloutTimers();
    const onRest = vi.fn();
    const { result } = renderHook(() => useCalloutRest(TOOLTIP_REST));

    result.current.arm(makePointer("mouse"), onRest);
    vi.advanceTimersByTime(CALLOUT_HOVER_DELAY_MS - 1);
    result.current.arm(makePointer("mouse"), onRest);
    vi.advanceTimersByTime(CALLOUT_HOVER_DELAY_MS - 1);
    expect(onRest).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);

    expect(onRest).toHaveBeenCalledTimes(1);
  });

  it("runs the rest at once while a callout is on screen", () => {
    startColdCalloutTimers();
    const release = holdCalloutsWarm();
    const onRest = vi.fn();
    const { result } = renderHook(() => useCalloutRest(TOOLTIP_REST));

    result.current.arm(makePointer("mouse"), onRest);
    release();

    expect(onRest).toHaveBeenCalledTimes(1);
  });
});
