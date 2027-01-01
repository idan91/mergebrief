import { readShortcutKey } from "@web/utils/single-key-shortcuts";
import { isTypingTarget } from "@web/utils/typingTarget";
import {
  PAGE_MOVING_KEYS,
  SCROLL_ABORT_EVENTS,
  SCROLL_MODIFIER_KEYS,
  SCROLL_PANEL_KEYS,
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

/** A page shortcut that leaves the scroll running: a chunk key or the panel key. */
function isKeptShortcut(event: Event): boolean {
  if (!(event instanceof KeyboardEvent)) {
    return false;
  }
  const modified = event.metaKey || event.ctrlKey || event.altKey;
  const heardAsShortcut = !modified && !isTypingTarget(event.target);
  if (!heardAsShortcut) {
    return false;
  }
  const key = readShortcutKey(event);
  const togglesPanel = !event.shiftKey && SCROLL_PANEL_KEYS.has(key);
  const keepsScroll = SCROLL_STEERING_KEYS.has(key) || togglesPanel;

  return keepsScroll;
}

function isModifierKey(event: Event): boolean {
  if (!(event instanceof KeyboardEvent)) {
    return false;
  }

  return SCROLL_MODIFIER_KEYS.has(event.key);
}

/**
 * The reader moving the page themselves: a wheel, a touch, a press, a step
 * through history, or a key the browser moves the page on.
 */
export function isPageMovingInput(input: Event): boolean {
  if (input.type !== "keydown") {
    return true;
  }
  const movesPage =
    input instanceof KeyboardEvent && PAGE_MOVING_KEYS.has(input.key);

  return movesPage;
}

/**
 * The user's own input aborts the scroll: a late correction would yank them
 * away from wherever they moved. Capture phase, so a control that stops
 * propagation still ends it. `cancelScroll` gets the input that ended it.
 * Returns the remover, so a stale scroll's listeners never survive into the
 * next one and cancel it.
 */
export function armScrollAbort(
  cancelScroll: (input: Event) => void,
): () => void {
  const abortScroll = (event: Event) => {
    const keepsScroll =
      isSteeringPress(event) || isKeptShortcut(event) || isModifierKey(event);
    if (!keepsScroll) {
      cancelScroll(event);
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
