// @vitest-environment jsdom
import { fireEvent } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  CALLOUT_HOVER_DELAY_MS,
  CLOSES_ON_PAGE_SCROLL,
  STAYS_THROUGH_PAGE_SCROLL,
} from "./consts";
import {
  areOnlyTooltipsOpen,
  crossesFocusBoundary,
  deriveScrollDistance,
  isInsideCallout,
  setContentTabStop,
  startCalloutRest,
} from "./utils";

afterEach(() => {
  vi.useRealTimers();
  document.body.replaceChildren();
});

describe("startCalloutRest", () => {
  it("runs the rest once the delay has passed, and only once", () => {
    vi.useFakeTimers();
    const onRest = vi.fn();

    startCalloutRest(onRest, STAYS_THROUGH_PAGE_SCROLL);
    vi.advanceTimersByTime(CALLOUT_HOVER_DELAY_MS - 1);
    expect(onRest).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1 + CALLOUT_HOVER_DELAY_MS);

    expect(onRest).toHaveBeenCalledTimes(1);
  });

  it.each([
    [
      "Escape",
      STAYS_THROUGH_PAGE_SCROLL,
      () => fireEvent.keyDown(document.body, { key: "Escape" }),
    ],
    ["a page scroll", CLOSES_ON_PAGE_SCROLL, () => fireEvent.scroll(window)],
    [
      "a nested scroll",
      CLOSES_ON_PAGE_SCROLL,
      () => fireEvent.scroll(document.body),
    ],
  ])("runs nothing once %s ends the wait", (_name, policy, interrupt) => {
    vi.useFakeTimers();
    const onRest = vi.fn();

    startCalloutRest(onRest, policy);
    interrupt();
    vi.advanceTimersByTime(CALLOUT_HOVER_DELAY_MS);

    expect(onRest).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("runs nothing once its caller ends the wait", () => {
    vi.useFakeTimers();
    const onRest = vi.fn();

    const cancel = startCalloutRest(onRest, STAYS_THROUGH_PAGE_SCROLL);
    cancel();
    vi.advanceTimersByTime(CALLOUT_HOVER_DELAY_MS);

    expect(onRest).not.toHaveBeenCalled();
  });

  it("waits through a scroll for a callout that stays through one", () => {
    vi.useFakeTimers();
    const onRest = vi.fn();

    startCalloutRest(onRest, STAYS_THROUGH_PAGE_SCROLL);
    fireEvent.scroll(window);
    vi.advanceTimersByTime(CALLOUT_HOVER_DELAY_MS);

    expect(onRest).toHaveBeenCalledTimes(1);
  });

  it("waits through a scroll inside another callout", () => {
    vi.useFakeTimers();
    const onRest = vi.fn();
    const callout = document.createElement("span");
    callout.setAttribute("data-callout", "");
    document.body.append(callout);

    startCalloutRest(onRest, CLOSES_ON_PAGE_SCROLL);
    fireEvent.scroll(callout);
    vi.advanceTimersByTime(CALLOUT_HOVER_DELAY_MS);

    expect(onRest).toHaveBeenCalledTimes(1);
  });

  it("waits through a key that is not Escape", () => {
    vi.useFakeTimers();
    const onRest = vi.fn();

    startCalloutRest(onRest, STAYS_THROUGH_PAGE_SCROLL);
    fireEvent.keyDown(document.body, { key: "j" });
    vi.advanceTimersByTime(CALLOUT_HOVER_DELAY_MS);

    expect(onRest).toHaveBeenCalledTimes(1);
  });

  it("leaves the Escape that ended the wait to the page", () => {
    vi.useFakeTimers();
    const onPageKey = vi.fn();
    window.addEventListener("keydown", onPageKey);

    startCalloutRest(vi.fn(), STAYS_THROUGH_PAGE_SCROLL);
    const unhandled = fireEvent.keyDown(document.body, { key: "Escape" });
    window.removeEventListener("keydown", onPageKey);

    expect(onPageKey).toHaveBeenCalledTimes(1);
    expect(unhandled).toBe(true);
  });
});

describe("isInsideCallout", () => {
  it("is true for a node inside a callout root and false outside one", () => {
    const callout = document.createElement("span");
    callout.setAttribute("data-callout", "");
    const inner = document.createElement("span");
    callout.append(inner);
    const outside = document.createElement("span");
    document.body.append(callout, outside);

    expect(isInsideCallout(inner)).toBe(true);
    expect(isInsideCallout(callout)).toBe(true);
    expect(isInsideCallout(outside)).toBe(false);
    expect(isInsideCallout(document)).toBe(false);
    expect(isInsideCallout(null)).toBe(false);
  });
});

function addCallout(role: string | undefined): void {
  const callout = document.createElement("span");
  callout.setAttribute("data-callout", "");
  if (role !== undefined) {
    callout.setAttribute("role", role);
  }
  document.body.append(callout);
}

describe("areOnlyTooltipsOpen", () => {
  it("is false with no callout on screen", () => {
    expect(areOnlyTooltipsOpen()).toBe(false);
  });

  it("is true while every callout on screen is a tooltip", () => {
    addCallout("tooltip");
    addCallout("tooltip");

    expect(areOnlyTooltipsOpen()).toBe(true);
  });

  it("is false once a callout that holds a control is open too", () => {
    addCallout("tooltip");
    addCallout(undefined);

    expect(areOnlyTooltipsOpen()).toBe(false);
  });
});

describe("setContentTabStop", () => {
  it("adds and drops the tab stop on a live scroller", () => {
    const content = document.createElement("span");

    setContentTabStop(content, { tabStop: true, portalParked: false });
    expect(content.getAttribute("tabindex")).toBe("0");
    setContentTabStop(content, { tabStop: false, portalParked: false });
    expect(content.hasAttribute("tabindex")).toBe(false);
  });

  it("writes a parked scroller's change into its parked value", () => {
    const content = document.createElement("span");
    content.setAttribute("tabindex", "-1");
    content.setAttribute("data-tabindex", "0");

    setContentTabStop(content, { tabStop: false, portalParked: true });
    expect(content.getAttribute("tabindex")).toBe("-1");
    expect(content.getAttribute("data-tabindex")).toBe("");

    setContentTabStop(content, { tabStop: true, portalParked: true });
    expect(content.getAttribute("data-tabindex")).toBe("0");
  });

  it("parks a stop gained while the portal is parked", () => {
    const content = document.createElement("span");

    setContentTabStop(content, { tabStop: true, portalParked: true });
    expect(content.getAttribute("tabindex")).toBe("-1");
    expect(content.getAttribute("data-tabindex")).toBe("0");
  });
});

describe("crossesFocusBoundary", () => {
  it("is true only when focus moves across the container's edge", () => {
    const container = document.createElement("div");
    const inner = document.createElement("button");
    container.append(inner);
    const outside = document.createElement("button");
    document.body.append(container, outside);

    function crossesFrom(other: Element | null): boolean {
      return crossesFocusBoundary(
        container,
        new FocusEvent("focusout", { relatedTarget: other }),
      );
    }
    expect(crossesFrom(outside)).toBe(true);
    expect(crossesFrom(null)).toBe(true);
    expect(crossesFrom(inner)).toBe(false);
  });
});

it.each([
  ["ArrowDown", 20],
  ["ArrowUp", -20],
  ["PageDown", 80],
  ["PageUp", -80],
  ["Enter", undefined],
] as const)("maps %s to the preview scroll distance", (key, distance) => {
  expect(deriveScrollDistance(key, 20, 100)).toBe(distance);
});
