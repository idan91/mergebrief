import { act, fireEvent } from "@testing-library/react";
import { vi } from "vitest";

import {
  CALLOUT_HOVER_DELAY_MS,
  CALLOUT_WARM_MS,
  PREVIEW_HOVER_DELAY_MS,
} from "@web/components/Callout/consts";

const COLD_CLOCK_STEP_MS = 10 * (CALLOUT_WARM_MS + CALLOUT_HOVER_DELAY_MS);

let coldClock = Date.now();

/** Fake timers on a clock past any earlier test's warm callout window. */
export function startColdCalloutTimers(): void {
  coldClock += COLD_CLOCK_STEP_MS;
  vi.useFakeTimers({ now: coldClock });
}

/** A mouse resting on `element` for a preview card's hover delay, too short for a tooltip; call under `startColdCalloutTimers`. */
export function restMouseOn(element: Element): void {
  fireEvent.pointerEnter(element, { pointerType: "mouse" });
  act(() => {
    vi.advanceTimersByTime(PREVIEW_HOVER_DELAY_MS);
  });
}

/** Focus that arrives from the keyboard, which jsdom cannot tell from a pointer's. */
export function focusByKeyboard(element: HTMLElement): void {
  vi.spyOn(element, "matches").mockImplementation(
    (selector) => selector === ":focus-visible",
  );
  fireEvent.focus(element);
}

type CalloutDismissal = readonly [
  name: string,
  dismiss: (trigger: HTMLElement) => void,
];

const ESCAPE_DISMISSAL: CalloutDismissal = [
  "Escape",
  (trigger) => {
    fireEvent.keyDown(trigger, { key: "Escape" });
  },
];

/** The ways a focused trigger loses its callout without a click, by name. */
export const CALLOUT_DISMISSALS: readonly CalloutDismissal[] = [
  [
    "blur",
    (trigger) => {
      fireEvent.blur(trigger);
    },
  ],
  ESCAPE_DISMISSAL,
];

/** One more for a callout that closes when the page under it scrolls. */
export const PAGE_SCROLL_DISMISSAL: CalloutDismissal = [
  "a page scroll",
  () => {
    fireEvent.scroll(window);
  },
];

/** What ends a hover still counting for a callout that closes on a page scroll, with no focus or leave. */
export const HOVER_INTERRUPTIONS: readonly CalloutDismissal[] = [
  ESCAPE_DISMISSAL,
  PAGE_SCROLL_DISMISSAL,
];
