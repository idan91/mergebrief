import { readShortcutKey } from "@web/utils/single-key-shortcuts";
import { isTypingTarget } from "@web/utils/typingTarget";
import {
  SCROLL_ABORT_EVENTS,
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

/** A modifier pressed by itself moves nothing, and the chord it opens may steer. */
function isModifierKey(event: Event): boolean {
  if (!(event instanceof KeyboardEvent)) {
    return false;
  }

  const { key } = event;
  const modifier =
    key === "Shift" || key === "Control" || key === "Alt" || key === "Meta";
  return modifier;
}

interface ScrollAbortOptions {
  /**
   * The scroll is the one the chunk keys steer: a press replaces it with the
   * next chunk's, or names no chunk and leaves it to finish. Only such a
   * scroll runs on through a chunk key and a modifier pressed by itself.
   */
  steeredByChunkKeys: boolean;
}

/**
 * The user's own input aborts the scroll: a late correction would yank them
 * away from wherever they moved. Capture phase, so a control that stops
 * propagation still ends it. Returns the remover, so a stale scroll's
 * listeners never survive into the next one and cancel it.
 */
export function armScrollAbort(
  cancelScroll: () => void,
  options?: ScrollAbortOptions,
): () => void {
  const steeredByChunkKeys = options?.steeredByChunkKeys === true;
  const abortScroll = (event: Event) => {
    const steeringKey =
      steeredByChunkKeys && (isSteeringKey(event) || isModifierKey(event));
    const keepsScroll = isSteeringPress(event) || steeringKey;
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
