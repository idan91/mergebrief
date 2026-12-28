import { useEffect, useId, useRef, useState } from "react";

import type { OpenChangeReason } from "@floating-ui/react";
import { isInsideCallout } from "@web/components/Callout/utils";
import type { RailTarget } from "./types";

export interface RailHover extends RailTarget {
  el: HTMLElement;
  key: number;
}

export interface RailHoverState {
  readonly railHover: RailHover | null;
  readonly descriptionId: string;
  readonly handleRailEnter: (target: RailTarget, el: HTMLElement) => void;
  readonly handleRailLeave: (
    el: HTMLElement,
    reason?: OpenChangeReason,
  ) => void;
}

/**
 * The revision rail's hovered run and the cell it belongs to. Mouse-leave is
 * owned by the callout's hover system (safePolygon), so the pointer can
 * travel into the callout; the close here is the keyboard path (blur), and
 * a close names its anchor because the previous cell's leave lands after
 * the next cell's enter.
 */
export function useRailHover(): RailHoverState {
  const [railHover, setRailHover] = useState<RailHover | null>(null);
  const descriptionId = useId();
  const railHoverSeq = useRef(0);

  useEffect(() => {
    if (!railHover) {
      return;
    }
    // Tabbing back can deliver the previous focus scroll after the preview opens.
    const { scrollX, scrollY } = window;
    const { el } = railHover;
    const initialTop = el.getBoundingClientRect().top;
    const close = (event: Event) => {
      const queuedDocumentScroll =
        event.target === document &&
        window.scrollX === scrollX &&
        window.scrollY === scrollY;
      if (queuedDocumentScroll || isInsideCallout(event.target)) {
        return;
      }
      // Scroll anchoring can round a fractional height change above a
      // focused marker to a pixel of document scroll without moving it.
      const anchored =
        event.target === document &&
        document.activeElement === el &&
        window.scrollX === scrollX;
      if (anchored) {
        const top = el.getBoundingClientRect().top;
        if (Math.round(top) === Math.round(initialTop)) {
          return;
        }
      }
      setRailHover(null);
    };
    window.addEventListener("scroll", close, { capture: true, passive: true });
    return () => window.removeEventListener("scroll", close, { capture: true });
  }, [railHover]);

  const handleRailEnter = (target: RailTarget, el: HTMLElement) => {
    railHoverSeq.current += 1;
    const next = { ...target, el, key: railHoverSeq.current };
    setRailHover((current) => (current?.el === el ? current : next));
  };
  const handleRailLeave = (el: HTMLElement, reason?: OpenChangeReason) => {
    // A tap can emit a synthetic mouseleave immediately after focusing the trigger.
    const pointerLeft = reason === "hover" || reason === "safe-polygon";
    const focused = document.activeElement === el;
    if (pointerLeft && focused) {
      return;
    }
    setRailHover((current) => (current?.el === el ? null : current));
  };

  return { railHover, descriptionId, handleRailEnter, handleRailLeave };
}
