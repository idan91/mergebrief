import { useMediaQuery } from "./useMediaQuery";
import { TABLET_BREAKPOINT_PX } from "./useViewportBoundary";

// styles/breakpoints.test.ts keeps these equal to small-mobile, mobile and landscape-height in styles/_functions.scss.
export const SMALL_MOBILE_BREAKPOINT_PX = 760;
export const MOBILE_BREAKPOINT_PX = 880;
export const LANDSCAPE_HEIGHT_PX = 500;

/**
 * A phone held sideways, as `for-landscape-phone` reads it: short, no wider
 * than a tablet, and touched. Height keys it because a large phone lands
 * past the mobile width; the coarse pointer keeps a short desktop window out,
 * and the orientation a split-screen portrait pane.
 */
// oxlint-disable-next-line house/no-shout-case-copy -- a media query, not copy
export const LANDSCAPE_PHONE_QUERY = `(orientation: landscape) and (height <= ${LANDSCAPE_HEIGHT_PX}px) and (width <= ${TABLET_BREAKPOINT_PX}px) and (pointer: coarse)`;

export const MOBILE_WIDTH_QUERY = `(width <= ${MOBILE_BREAKPOINT_PX}px)`;

/** Any phone, as `for-phone` reads it: the portrait width or the landscape shape. */
export const MOBILE_QUERY = `${MOBILE_WIDTH_QUERY}, ${LANDSCAPE_PHONE_QUERY}`;

/** A phone held sideways right now, for code answering an event, never a render. */
export function readLandscapePhone(): boolean {
  return window.matchMedia(LANDSCAPE_PHONE_QUERY).matches;
}

/** At or under the mobile breakpoint or a phone held sideways; wide during SSR. */
export function useMobileViewport(): boolean {
  return useMediaQuery(MOBILE_QUERY);
}

/** Width alone decides whether a tab rail fits, including on landscape phones. */
export function useMobileWidth(): boolean {
  return useMediaQuery(MOBILE_WIDTH_QUERY);
}
