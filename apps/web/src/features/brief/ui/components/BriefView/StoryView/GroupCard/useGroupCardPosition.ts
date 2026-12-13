import { useLayoutEffect, useRef, useState, type RefObject } from "react";

import { useStuckAttributes } from "@web/hooks/useStuckAttributes";
import {
  readNumericCssVar,
  STICKY_STACK_HEIGHT_VAR,
} from "@web/utils/css-vars";
import { HOLD_FRAMES } from "../../reading/useHeldCardPosition";
import { armScrollAbort } from "../../scroll-to-target/engine/abort";
import { PLACED_DRIFT_PX } from "../../scroll-to-target/engine/consts";

interface GroupCardPosition {
  cardRef: RefObject<HTMLElement | null>;
  fits: boolean;
}

// Opening a note can release the card several screens above its trigger.
// The newly visible chunks can move the group again as they are measured.
function holdCardTop(card: HTMLElement, heldTop: number) {
  let framesLeft = HOLD_FRAMES;
  let frame: number;
  const disarm = armScrollAbort(stop);

  function stop() {
    cancelAnimationFrame(frame);
    disarm();
  }

  function correct() {
    const top = card.getBoundingClientRect().top - heldTop;
    if (Math.abs(top) > PLACED_DRIFT_PX) {
      window.scrollBy({ top, behavior: "instant" });
    }
    framesLeft -= 1;
    if (framesLeft > 0) {
      frame = requestAnimationFrame(correct);
    } else {
      disarm();
    }
  }

  correct();
  return stop;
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

    const anchor = heldTop.current;
    heldTop.current = undefined;
    const release =
      anchor === undefined ? undefined : holdCardTop(card, anchor);

    let previousHeight = card.getBoundingClientRect().height;
    const measure = () => {
      const { height, top } = card.getBoundingClientRect();
      const stackHeight = readNumericCssVar(STICKY_STACK_HEIGHT_VAR);
      const room = window.innerHeight - stackHeight;
      const fitsNow = height > 0 && height <= room;
      const growingPastStack = fits && !fitsNow && height > previousHeight;
      const interacting =
        growingPastStack && card.matches(":focus-within, :hover");
      const pinned = Math.abs(top - stackHeight) <= PLACED_DRIFT_PX;
      if (interacting && pinned) {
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
      release?.();
      window.removeEventListener("resize", measure);
      stack.disconnect();
      size.disconnect();
    };
  }, [cardRef, fits]);

  return { cardRef, fits };
}
