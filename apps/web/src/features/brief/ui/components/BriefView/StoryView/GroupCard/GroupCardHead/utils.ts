import type { FocusEvent } from "react";

import { MOBILE_QUERY } from "@web/hooks/useMobileViewport";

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
    event.currentTarget.scrollIntoView(REVEAL_GROUP_META);
  }
}
