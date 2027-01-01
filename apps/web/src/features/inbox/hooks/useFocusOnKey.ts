import { useEffect, useEffectEvent } from "react";

import { isInsideOverlay } from "@web/utils/overlay-target";
import {
  isSuppressedSingleKey,
  readShortcutKey,
} from "@web/utils/single-key-shortcuts";
import { isTypingTarget } from "@web/utils/typingTarget";

/**
 * One key pressed on the page focuses a field, and selects its text when
 * asked to. A key typed into a field, pressed inside an open menu or with
 * single-key shortcuts off is left alone.
 */
export function useFocusOnKey(key: string, focus: () => void): void {
  const focusField = useEffectEvent(focus);
  useEffect(() => {
    function focusOnKey(event: KeyboardEvent): void {
      const pressed = readShortcutKey(event) === key;
      const modified = event.metaKey || event.ctrlKey || event.altKey;
      if (!pressed || modified) {
        return;
      }
      if (isTypingTarget(event.target) || isInsideOverlay(event.target)) {
        return;
      }
      if (isSuppressedSingleKey(event)) {
        return;
      }
      event.preventDefault();
      focusField();
    }
    window.addEventListener("keydown", focusOnKey);
    return () => window.removeEventListener("keydown", focusOnKey);
  }, [key]);
}
