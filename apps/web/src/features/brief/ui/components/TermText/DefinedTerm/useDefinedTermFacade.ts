import { useEffect, useState, type FocusEvent } from "react";

import { useCalloutHover } from "@web/components/Callout/useCalloutHover";
import { isInsideCallout } from "@web/components/Callout/utils";

export function useDefinedTermFacade() {
  const [anchor, setAnchor] = useState<HTMLButtonElement | null>(null);
  const { open, arm, disarm, show, close } = useCalloutHover();

  // A scroll leaves the meaning behind its word, and a tap elsewhere never
  // blurs the word on iOS, where a tapped button takes no focus. Tabbing to a
  // word off screen scrolls to it, so keyboard focus keeps its meaning open.
  useEffect(() => {
    if (!open) {
      return undefined;
    }
    const leave = ({ target, type }: Event) => {
      if (type === "scroll" && anchor?.matches(":focus-visible")) {
        return;
      }
      const outside = !(target instanceof Node) || !anchor?.contains(target);
      if (outside && !isInsideCallout(target)) {
        close();
      }
    };
    window.addEventListener("scroll", leave, { capture: true, passive: true });
    window.addEventListener("pointerdown", leave);
    return () => {
      window.removeEventListener("scroll", leave, { capture: true });
      window.removeEventListener("pointerdown", leave);
    };
  });

  function openOnKeyboardFocus({ currentTarget }: FocusEvent): void {
    if (currentTarget.matches(":focus-visible")) {
      show();
    }
  }

  return {
    anchor,
    attach: setAnchor,
    open,
    arm,
    disarm,
    close,
    openOnKeyboardFocus,
    toggle: open ? close : show,
  };
}
