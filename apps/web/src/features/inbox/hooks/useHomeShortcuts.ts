import { useEffect, useState } from "react";

import { isInsideOverlay } from "../../../utils/overlay-target";
import { isTypingTarget } from "../../../utils/typingTarget";
import { isSuppressedSingleKey } from "@web/utils/single-key-shortcuts";

const TOGGLE_KEY = "?";

export interface HomeShortcuts {
  readonly isOpen: boolean;
  readonly open: () => void;
  readonly close: () => void;
}

/**
 * The Home shortcuts dialog: "?" toggles it from the page, or from inside
 * the dialog itself; a "?" typed into a field or pressed inside another
 * open menu is theirs. Disabled, it never opens and listens to nothing.
 */
export function useHomeShortcuts(enabled: boolean): HomeShortcuts {
  const [isOpen, setOpen] = useState(false);

  useEffect(() => {
    if (!enabled) {
      setOpen(false);
      return undefined;
    }
    function toggleOnKey(event: KeyboardEvent): void {
      const modified = event.metaKey || event.ctrlKey || event.altKey;
      if (event.key !== TOGGLE_KEY || modified) {
        return;
      }
      if (isTypingTarget(event.target) || isSuppressedSingleKey(event)) {
        return;
      }
      if (isInsideOverlay(event.target) && !isOpen) {
        return;
      }
      event.preventDefault();
      setOpen(!isOpen);
    }
    window.addEventListener("keydown", toggleOnKey);
    return () => window.removeEventListener("keydown", toggleOnKey);
  }, [enabled, isOpen]);

  return {
    isOpen,
    open: () => setOpen(true),
    close: () => setOpen(false),
  };
}
