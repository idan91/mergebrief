import type { KeyboardEvent } from "react";
import {
  CALLOUT_ROOT_SELECTOR,
  CALLOUT_CONTENT_SELECTOR,
  FALLBACK_LINE_HEIGHT_PX,
  CALLOUT_WARM_MS,
  PARKED_TABINDEX_ATTRIBUTE,
} from "./consts";
import type { CalloutRestPolicy, ContentTabStopState } from "./types";

let openCallouts = 0;
let warmUntil = 0;

/** Marks one callout on screen; the returned function marks it gone. */
export function holdCalloutsWarm(): () => void {
  openCallouts += 1;
  return () => {
    openCallouts -= 1;
    warmUntil = Date.now() + CALLOUT_WARM_MS;
  };
}

/** Whether a callout is on screen, or left just now: the next skips its delay. */
export function areCalloutsWarm(): boolean {
  const anyOnScreen = openCallouts > 0;
  const leftJustNow = Date.now() < warmUntil;
  return anyOnScreen || leftJustNow;
}

/** Whether an event target or focused node sits inside any open callout. */
export function isInsideCallout(target: EventTarget | null): boolean {
  return (
    target instanceof Element && target.closest(CALLOUT_ROOT_SELECTOR) !== null
  );
}

/**
 * Tells a document scroll that ended before this call from a new one: the
 * browser can report it a frame late, with the page already where it is now.
 */
export function createLateScrollCheck(): (event: Event) => boolean {
  const { scrollX, scrollY } = window;
  return (event) => {
    const pageStayed =
      event.target === document &&
      window.scrollX === scrollX &&
      window.scrollY === scrollY;
    return pageStayed;
  };
}

/**
 * Runs `onRest` once the policy's delay has passed. What would close the open
 * callout ends the wait for it too: an Escape, and a page scroll where the
 * policy says so. The returned function ends it as well.
 */
export function startCalloutRest(
  onRest: () => void,
  { delayMs, closesOnPageScroll }: CalloutRestPolicy,
): () => void {
  const waiting = new AbortController();
  const timer = window.setTimeout(() => {
    waiting.abort();
    onRest();
  }, delayMs);
  const cancel = () => {
    window.clearTimeout(timer);
    waiting.abort();
  };
  const listenerOptions = {
    capture: true,
    passive: true,
    signal: waiting.signal,
  };
  window.addEventListener(
    "keydown",
    (event) => {
      if (event.key === "Escape") {
        cancel();
      }
    },
    listenerOptions,
  );
  if (closesOnPageScroll) {
    const isLateScroll = createLateScrollCheck();
    window.addEventListener(
      "scroll",
      (event) => {
        const keepsWaiting =
          isLateScroll(event) || isInsideCallout(event.target);
        if (!keepsWaiting) {
          cancel();
        }
      },
      listenerOptions,
    );
  }
  return cancel;
}

/**
 * Whether tooltips are the only callouts on screen. Each swallows the Escape
 * that closes it, so a page key that must not wait a press for one asks first.
 */
export function areOnlyTooltipsOpen(): boolean {
  const callouts = [...document.querySelectorAll(CALLOUT_ROOT_SELECTOR)];
  const onlyTooltips =
    callouts.length > 0 &&
    callouts.every((callout) => callout.getAttribute("role") === "tooltip");
  return onlyTooltips;
}

/** Whether focus moved into or out of the container, floating-ui's park test. */
export function crossesFocusBoundary(
  container: Element,
  event: FocusEvent,
): boolean {
  const other = event.relatedTarget;
  return !(other instanceof Node) || !container.contains(other);
}

/**
 * Adds or drops the scroller's tab stop. While the portal is parked the change
 * goes into the parked value, so floating-ui never restores a stale one and a
 * new stop waits for focus to return, as floating-ui would have parked it.
 */
export function setContentTabStop(
  content: HTMLElement,
  { tabStop, portalParked }: ContentTabStopState,
): void {
  if (content.hasAttribute(PARKED_TABINDEX_ATTRIBUTE)) {
    content.setAttribute(PARKED_TABINDEX_ATTRIBUTE, tabStop ? "0" : "");
    return;
  }

  if (tabStop && portalParked) {
    content.setAttribute(PARKED_TABINDEX_ATTRIBUTE, "0");
    content.setAttribute("tabindex", "-1");
  } else if (tabStop) {
    content.setAttribute("tabindex", "0");
  } else {
    content.removeAttribute("tabindex");
  }
}

/**
 * Calls `onResize` when the scroller or any of its children resizes, children
 * added after the first call included. Returns the teardown.
 */
export function observeContentSize(
  content: HTMLElement,
  onResize: () => void,
): () => void {
  const resizes = new ResizeObserver(onResize);
  function observeChildren() {
    for (const child of Array.from(content.children)) {
      resizes.observe(child);
    }
  }
  const mutations = new MutationObserver((records) => {
    for (const record of records) {
      for (const node of Array.from(record.removedNodes)) {
        if (node instanceof Element) {
          resizes.unobserve(node);
        }
      }
    }
    observeChildren();
    onResize();
  });

  resizes.observe(content);
  observeChildren();
  mutations.observe(content, { childList: true });
  return () => {
    resizes.disconnect();
    mutations.disconnect();
  };
}

export function deriveScrollDistance(
  key: string,
  line: number,
  height: number,
): number | undefined {
  const page = Math.max(line, height - line);
  switch (key) {
    case "ArrowDown":
      return line;
    case "ArrowUp":
      return -line;
    case "PageDown":
      return page;
    case "PageUp":
      return -page;
    default:
      return undefined;
  }
}

export function scrollDescribedCallout(event: KeyboardEvent<HTMLElement>) {
  if (event.altKey || event.metaKey || event.ctrlKey || event.shiftKey) {
    return;
  }
  const id = event.currentTarget.getAttribute("aria-describedby");
  if (!id) {
    return;
  }
  const description = document.getElementById(id);
  const content = description?.closest<HTMLElement>(CALLOUT_CONTENT_SELECTOR);
  if (!content || content.scrollHeight <= content.clientHeight) {
    return;
  }
  const line =
    Number.parseFloat(getComputedStyle(content).lineHeight) ||
    FALLBACK_LINE_HEIGHT_PX;
  const distance = deriveScrollDistance(event.key, line, content.clientHeight);
  if (distance === undefined) {
    return;
  }
  event.preventDefault();
  event.stopPropagation();
  content.scrollBy({ top: distance });
}
