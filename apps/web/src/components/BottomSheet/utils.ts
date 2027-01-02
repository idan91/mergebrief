import {
  DISMISS_DISTANCE_RATIO,
  EXPAND_DISTANCE_PX,
  FLICK_VELOCITY_PX_PER_MS,
  LEAVING_SHEET_SELECTOR,
} from "./consts";
import {
  BottomSheetDragReleases,
  BottomSheetHeights,
  type BottomSheetDragEnd,
  type BottomSheetDragRelease,
} from "./types";

/** What a drag on the handle does as the pointer lets go. */
export function resolveDragRelease({
  offsetPx,
  velocityPxPerMs,
  sheetHeightPx,
  height,
}: BottomSheetDragEnd): BottomSheetDragRelease {
  const full = height === BottomSheetHeights.FULL;
  const pulledFarDown = offsetPx > sheetHeightPx * DISMISS_DISTANCE_RATIO;
  const flickedDown =
    offsetPx > 0 && velocityPxPerMs > FLICK_VELOCITY_PX_PER_MS;
  const sentDown = pulledFarDown || flickedDown;
  if (sentDown) {
    return full
      ? BottomSheetDragReleases.SHRINK
      : BottomSheetDragReleases.DISMISS;
  }

  const pushedFarUp = offsetPx < -EXPAND_DISTANCE_PX;
  const flickedUp = offsetPx < 0 && velocityPxPerMs < -FLICK_VELOCITY_PX_PER_MS;
  const sentUp = !full && (pushedFarUp || flickedUp);
  if (sentUp) {
    return BottomSheetDragReleases.EXPAND;
  }

  return BottomSheetDragReleases.SETTLE;
}

/** Takes focus off whatever holds it inside `container`; the page has it after. */
export function releaseFocusWithin(container: HTMLElement | undefined): void {
  const focused = document.activeElement;
  if (!(focused instanceof HTMLElement)) {
    return;
  }

  if (container?.contains(focused)) {
    focused.blur();
  }
}

/**
 * Whether a reader put focus on another control while a sheet's exit played.
 * The sheet's `close` runs after that exit, so a caller that sends focus back
 * to its opener there asks first: the opener taking it would blur the
 * reader's control and could scroll the page to itself.
 */
export function hasReaderFocusedElsewhere(): boolean {
  if (document.querySelector(LEAVING_SHEET_SELECTOR) === null) {
    return false;
  }

  const focused = document.activeElement;
  if (focused === null || focused === document.body) {
    return false;
  }
  return focused.closest("[inert]") === null;
}
