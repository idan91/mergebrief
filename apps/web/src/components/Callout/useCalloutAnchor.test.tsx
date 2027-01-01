// @vitest-environment jsdom
import { act, fireEvent, renderHook } from "@testing-library/react";
import type { PointerEvent } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { startColdCalloutTimers } from "@web/test/callouts";

import { CALLOUT_HOVER_DELAY_MS } from "./consts";
import { useCalloutAnchor } from "./useCalloutAnchor";

afterEach(() => {
  vi.useRealTimers();
  document.body.replaceChildren();
});

function makePointer(pointerType: string): PointerEvent {
  return { pointerType } as unknown as PointerEvent;
}

function addTrigger(): HTMLButtonElement {
  const trigger = document.createElement("button");
  document.body.append(trigger);
  return trigger;
}

describe("useCalloutAnchor", () => {
  it("opens on the anchor once a mouse has rested, not before", () => {
    startColdCalloutTimers();
    const trigger = addTrigger();
    const { result } = renderHook(() => useCalloutAnchor());

    act(() => result.current.arm(makePointer("mouse"), trigger));
    expect(result.current.anchor).toBeUndefined();
    act(() => {
      vi.advanceTimersByTime(CALLOUT_HOVER_DELAY_MS);
    });

    expect(result.current.anchor).toBe(trigger);
  });

  it.each(["touch", "pen"])("leaves a %s to the click", (pointerType) => {
    startColdCalloutTimers();
    const trigger = addTrigger();
    const { result } = renderHook(() => useCalloutAnchor());

    act(() => result.current.arm(makePointer(pointerType), trigger));
    act(() => {
      vi.advanceTimersByTime(CALLOUT_HOVER_DELAY_MS);
    });

    expect(result.current.anchor).toBeUndefined();
  });

  it("opens and closes where its caller places it", () => {
    const trigger = addTrigger();
    const { result } = renderHook(() => useCalloutAnchor());

    act(() => result.current.place(trigger));
    expect(result.current.anchor).toBe(trigger);
    act(() => result.current.place(undefined));

    expect(result.current.anchor).toBeUndefined();
  });

  it("drops a rest still counting when its caller closes it", () => {
    startColdCalloutTimers();
    const trigger = addTrigger();
    const { result } = renderHook(() => useCalloutAnchor());

    act(() => result.current.arm(makePointer("mouse"), trigger));
    act(() => result.current.place(undefined));
    act(() => {
      vi.advanceTimersByTime(CALLOUT_HOVER_DELAY_MS);
    });

    expect(result.current.anchor).toBeUndefined();
  });

  it("opens nothing once the page scrolls under a resting mouse", () => {
    startColdCalloutTimers();
    const trigger = addTrigger();
    const { result } = renderHook(() => useCalloutAnchor());

    act(() => result.current.arm(makePointer("mouse"), trigger));
    fireEvent.scroll(window);
    act(() => {
      vi.advanceTimersByTime(CALLOUT_HOVER_DELAY_MS);
    });

    expect(result.current.anchor).toBeUndefined();
  });

  it("closes on a page scroll and stays through its own content's", () => {
    const trigger = addTrigger();
    const content = document.createElement("span");
    content.setAttribute("data-callout", "");
    document.body.append(content);
    const { result } = renderHook(() => useCalloutAnchor());
    act(() => result.current.place(trigger));

    fireEvent.scroll(content);
    expect(result.current.anchor).toBe(trigger);
    fireEvent.scroll(window);

    expect(result.current.anchor).toBeUndefined();
  });
});
