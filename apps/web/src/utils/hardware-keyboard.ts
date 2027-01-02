import { isTypingTarget } from "./typingTarget";

/**
 * On the root element once a real keyboard has been used. The stylesheets
 * that hide a shortcuts button on a touch screen read it to show the button.
 */
export const HARDWARE_KEYBOARD_ATTRIBUTE = "data-hardware-keyboard";

const listeners = new Set<() => void>();
let used = false;

function markUsed(next: boolean): void {
  used = next;
  document.documentElement.toggleAttribute(HARDWARE_KEYBOARD_ATTRIBUTE, next);
  for (const listener of listeners) {
    listener();
  }
}

/** Whether a key has arrived from a real keyboard since the page began watching. */
export function readHardwareKeyboardUsed(): boolean {
  return used;
}

/** The server sees no key press; hydration starts from the same answer. */
export function readServerHardwareKeyboardUsed(): boolean {
  return false;
}

export function subscribeHardwareKeyboard(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/**
 * Watches for the first key pressed outside a text field. An on-screen
 * keyboard opens only for a field, so that key came from a real one.
 * Stopping the watch forgets the answer.
 */
export function watchHardwareKeyboard(): () => void {
  function onKeyDown(event: KeyboardEvent): void {
    if (isTypingTarget(event.target)) {
      return;
    }
    window.removeEventListener("keydown", onKeyDown, true);
    markUsed(true);
  }

  window.addEventListener("keydown", onKeyDown, true);
  return () => {
    window.removeEventListener("keydown", onKeyDown, true);
    markUsed(false);
  };
}
