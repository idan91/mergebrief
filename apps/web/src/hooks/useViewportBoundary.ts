import type { ValueOf } from "types/utils";

import { useMediaQuery } from "./useMediaQuery";

// Kept equal to $breakpoints.tablet in styles/_functions.scss by styles/breakpoints.test.ts.
export const TABLET_BREAKPOINT_PX = 1120;

export const ViewportBands = {
  DESKTOP: "desktop",
  NARROW: "narrow",
} as const;

export type ViewportBand = ValueOf<typeof ViewportBands>;

const NARROW_QUERY = `(width <= ${TABLET_BREAKPOINT_PX}px)`;

/** Which side of the tablet breakpoint the viewport is on; desktop during SSR. */
export function useViewportBoundary(): ViewportBand {
  return useMediaQuery(NARROW_QUERY)
    ? ViewportBands.NARROW
    : ViewportBands.DESKTOP;
}
