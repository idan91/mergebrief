import { useMediaQuery } from "./useMediaQuery";
import { SMALL_MOBILE_BREAKPOINT_PX } from "./useMobileViewport";

const NARROW_QUERY = `(width < ${SMALL_MOBILE_BREAKPOINT_PX}px)`;

/** Below the small mobile breakpoint, with a wide layout during SSR. */
export function useNarrowViewport(): boolean {
  return useMediaQuery(NARROW_QUERY);
}
