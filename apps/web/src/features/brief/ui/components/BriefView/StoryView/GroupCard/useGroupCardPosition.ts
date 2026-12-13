import { useLayoutEffect, useRef, useState, type RefObject } from "react";

import { useStuckAttributes } from "@web/hooks/useStuckAttributes";
import {
  readNumericCssVar,
  STICKY_STACK_HEIGHT_VAR,
} from "@web/utils/css-vars";

interface GroupCardPosition {
  cardRef: RefObject<HTMLElement | null>;
  fits: boolean;
}

export function useGroupCardPosition(): GroupCardPosition {
  const [fits, setFits] = useState(false);
  const heldTop = useRef<number | undefined>(undefined);

  // Reattach the stuck observer when the card changes position without
  // a viewport resize, e.g. when a risk note opens or closes.
  const stickyRef = useRef<HTMLElement>(null);
  const flowRef = useRef<HTMLElement>(null);
  const cardRef = fits ? stickyRef : flowRef;
  useStuckAttributes(cardRef);

  useLayoutEffect(() => {
    const card = cardRef.current;
    if (card === null) {
      return;
    }

    // An open note can release a pinned card several screens above its
    // trigger. Keep that card in place without anchoring ordinary resizes.
    if (heldTop.current !== undefined) {
      const top = card.getBoundingClientRect().top - heldTop.current;
      heldTop.current = undefined;
      window.scrollBy({ top, behavior: "instant" });
    }

    let previousHeight = card.getBoundingClientRect().height;
    const measure = () => {
      const { height, top } = card.getBoundingClientRect();
      const stackHeight = readNumericCssVar(STICKY_STACK_HEIGHT_VAR);
      const room = window.innerHeight - stackHeight;
      const fitsNow = height > 0 && height <= room;
      const growingPastStack = fits && !fitsNow && height > previousHeight;
      const interacting =
        growingPastStack && card.matches(":focus-within, :hover");
      if (interacting && top >= stackHeight) {
        heldTop.current = top;
      }
      previousHeight = height;
      setFits(fitsNow);
    };

    measure();
    const size = new ResizeObserver(measure);
    size.observe(card, { box: "border-box" });
    const stack = new MutationObserver(measure);
    stack.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["style"],
    });
    window.addEventListener("resize", measure);
    return () => {
      window.removeEventListener("resize", measure);
      stack.disconnect();
      size.disconnect();
    };
  }, [cardRef, fits]);

  return { cardRef, fits };
}
