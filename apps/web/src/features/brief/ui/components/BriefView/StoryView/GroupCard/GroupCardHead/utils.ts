import type { FocusEvent } from "react";

import { MOBILE_QUERY } from "@web/hooks/useMobileViewport";

const LAYOUT_FRAMES = 12;
const REVEAL_GROUP_META: ScrollIntoViewOptions = {
  block: "nearest",
  inline: "nearest",
  behavior: "instant",
};

export function revealGroupMeta(
  event: Pick<FocusEvent<HTMLElement>, "currentTarget" | "target">,
): void {
  const phone = window.matchMedia(MOBILE_QUERY).matches;
  const keyboard = event.target.matches(":focus-visible");
  if (phone && keyboard) {
    const { currentTarget, target } = event;
    currentTarget.scrollIntoView(REVEAL_GROUP_META);
    // Virtual cards above this control can still grow after the focus scroll.
    // Stop at the first manual scroll or focus change.
    let top = currentTarget.getBoundingClientRect().top;
    let offset = window.scrollY;
    let remaining = LAYOUT_FRAMES;
    function settle(): void {
      if (
        document.activeElement !== target ||
        offset !== window.scrollY ||
        !currentTarget.contains(target)
      ) {
        return;
      }
      if (currentTarget.getBoundingClientRect().top !== top) {
        currentTarget.scrollIntoView(REVEAL_GROUP_META);
        top = currentTarget.getBoundingClientRect().top;
        offset = window.scrollY;
      }
      remaining--;
      if (remaining > 0) {
        requestAnimationFrame(settle);
      }
    }
    requestAnimationFrame(settle);
  }
}
