import { readShortcutKey } from "@web/utils/single-key-shortcuts";
import { isTypingTarget } from "@web/utils/typingTarget";
import {
  SCROLL_ABORT_EVENTS,
  SCROLL_MODIFIER_KEYS,
  SCROLL_STEERING_KEYS,
  SCROLL_STEERING_PRESSES,
  SCROLL_STEERING_SELECTOR,
} from "./consts";

function isSteeringPress(event: Event): boolean {
  const pressed = event.target;
  if (!SCROLL_STEERING_PRESSES.has(event.type)) {
    return false;
  }
  if (!(pressed instanceof Element)) {
    return false;
  }
  return pressed.closest(SCROLL_STEERING_SELECTOR) !== null;
}

/** A chunk key as the page shortcuts hear it: alone, and outside a field. */
function isSteeringKey(event: Event): boolean {
  if (!(event instanceof KeyboardEvent)) {
    return false;
  }
  const modified = event.metaKey || event.ctrlKey || event.altKey;
  const heardAsShortcut = !modified && !isTypingTarget(event.target);
  if (!heardAsShortcut) {
    return false;
  }

  return SCROLL_STEERING_KEYS.has(readShortcutKey(event));
}

function isModifierKey(event: Event): boolean {
  if (!(event instanceof KeyboardEvent)) {
    return false;
  }

  return SCROLL_MODIFIER_KEYS.has(event.key);
}

/**
 * The user's own input aborts the scroll: a late correction would yank them
 * away from wherever they moved. Capture phase, so a control that stops
 * propagation still ends it. Returns the remover, so a stale scroll's
 * listeners never survive into the next one and cancel it.
 */
export function armScrollAbort(cancelScroll: () => void): () => void {
  const abortScroll = (event: Event) => {
    const keepsScroll =
      isSteeringPress(event) || isSteeringKey(event) || isModifierKey(event);
    if (!keepsScroll) {
      cancelScroll();
    }
  };
  for (const type of SCROLL_ABORT_EVENTS) {
    window.addEventListener(type, abortScroll, {
      capture: true,
      passive: true,
    });
  }
  return () => {
    for (const type of SCROLL_ABORT_EVENTS) {
      window.removeEventListener(type, abortScroll, { capture: true });
    }
  };
}
